use std::collections::{HashMap, HashSet};

use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use topcoat::{
    Result,
    context::{Cx, app_context},
    router::{
        RouterBuilder,
        content::Json,
        error::{bad_request, not_found},
        path_param, query_params, route,
    },
};

use crate::{
    auth,
    data::{
        Data,
        goals::{
            GoalPeriod, GoalPeriodWriteResult, NewGoalProfile, NewNutrientGoal, NutrientDefinition,
            NutrientTotal,
        },
    },
};

use super::water::{date, timezone};

const KJ_PER_KCAL: f64 = 4.184;

#[topcoat::router::query_params(error = bad_request)]
struct GoalQuery {
    date: String,
    include: Option<String>,
}

#[derive(Serialize)]
struct Nutrient {
    code: String,
    name: String,
    unit: String,
    goal: Option<f64>,
    show_by_default: bool,
}

#[derive(Serialize)]
struct Total {
    eaten: f64,
    incomplete: bool,
    unknown: bool,
}

#[derive(Serialize)]
struct NutrientProgress {
    code: String,
    #[serde(flatten)]
    total: Total,
}

#[derive(Serialize)]
struct Progress {
    calories: Total,
    water_ml: i64,
    nutrients: Vec<NutrientProgress>,
}

struct DayTotals {
    nutrients: Vec<NutrientTotal>,
    water_ml: i64,
}

#[derive(Serialize)]
struct Goals {
    starts_on: Option<NaiveDate>,
    daily_burn_kcal: Option<f64>,
    food_adjustment_kcal: Option<f64>,
    calorie_goal_kcal: Option<f64>,
    water_ml: Option<i32>,
    nutrients: Vec<Nutrient>,
    #[serde(skip_serializing_if = "Option::is_none")]
    progress: Option<Progress>,
}

#[derive(Deserialize)]
struct SaveGoalsInput {
    starts_on: String,
    daily_burn_kcal: Option<f64>,
    food_adjustment_kcal: Option<f64>,
    water_ml: Option<i32>,
    nutrients: Vec<SaveNutrientInput>,
}

#[derive(Deserialize)]
struct SaveNutrientInput {
    code: String,
    value: f64,
}

#[topcoat::router::query_params(error = bad_request)]
struct PeriodsQuery {
    from: String,
}

#[topcoat::router::query_params(error = bad_request)]
struct HistoryQuery {
    before: String,
    limit: Option<u32>,
}

#[derive(Serialize)]
struct PeriodsResponse {
    periods: Vec<GoalPeriod>,
    previous: Option<GoalPeriod>,
    nutrients: Vec<Nutrient>,
}

#[derive(Serialize)]
struct HistoryRow {
    period: GoalPeriod,
    until: Option<NaiveDate>,
}

#[derive(Serialize)]
struct HistoryResponse {
    rows: Vec<HistoryRow>,
    next: Option<NaiveDate>,
}

#[derive(Deserialize)]
struct SavePeriodInput {
    #[serde(flatten)]
    goals: SaveGoalsInput,
    previous_starts_on: Option<String>,
    until: Option<String>,
    #[serde(default)]
    replace_starts: Vec<String>,
}

path_param!(period_start: NaiveDate, error = bad_request);

pub fn register(builder: RouterBuilder) -> RouterBuilder {
    builder
        .route(get)
        .route(list_periods)
        .route(history)
        .route(save_period)
        .route(delete_period)
}

#[route(GET "/api/goals")]
#[tracing::instrument(name = "api::goals::get", level = "debug", skip_all)]
async fn get(cx: &Cx) -> Result<Json<Goals>> {
    let user = auth::require_user(cx).await?;
    let query = query_params::<GoalQuery>(cx)?;
    let date = date(&query.date)?;
    let include_progress = match query.include.as_deref() {
        None => false,
        Some("progress") => true,
        Some(_) => return Err(bad_request("include must be progress").into()),
    };
    let timezone = if include_progress {
        Some(timezone(&user)?)
    } else {
        None
    };
    let nutrient_totals = async {
        match timezone {
            Some(timezone) => data(cx)
                .visible_nutrient_totals(user.id, date, timezone.name())
                .await
                .map(Some),
            None => Ok(None),
        }
    };
    let water_total = async {
        match timezone {
            Some(timezone) => data(cx)
                .water_total(user.id, date, timezone.name())
                .await
                .map(Some),
            None => Ok(None),
        }
    };
    let definitions = async {
        if include_progress {
            data(cx).visible_nutrient_definitions(user.id, date).await
        } else {
            data(cx).nutrient_definitions().await
        }
    };
    let (definitions, profile, nutrient_totals, water_total) = tokio::try_join!(
        definitions,
        data(cx).goal_profile(user.id, date),
        nutrient_totals,
        water_total,
    )?;
    let totals = nutrient_totals
        .zip(water_total)
        .map(|(nutrients, water_ml)| DayTotals {
            nutrients,
            water_ml,
        });

    Ok(Json(response(definitions, profile, totals)))
}

#[route(GET "/api/goal-periods")]
#[tracing::instrument(name = "api::goals::periods", level = "debug", skip_all)]
async fn list_periods(cx: &Cx) -> Result<Json<PeriodsResponse>> {
    let user = auth::require_user(cx).await?;
    let query = query_params::<PeriodsQuery>(cx)?;
    let from = date(&query.from)?;
    let (periods, definitions) = tokio::try_join!(
        data(cx).goal_periods_from(user.id, from),
        data(cx).nutrient_definitions(),
    )?;
    let first_start = periods.first().map_or(from, |period| period.starts_on);
    let previous = data(cx)
        .goal_periods_before(user.id, first_start, 1)
        .await?
        .pop();
    Ok(Json(PeriodsResponse {
        periods,
        previous,
        nutrients: definitions
            .into_iter()
            .map(|definition| Nutrient {
                code: definition.code,
                name: definition.name,
                unit: definition.unit,
                goal: None,
                show_by_default: definition.show_by_default,
            })
            .collect(),
    }))
}

#[route(GET "/api/goal-periods/history")]
#[tracing::instrument(name = "api::goals::history", level = "debug", skip_all)]
async fn history(cx: &Cx) -> Result<Json<HistoryResponse>> {
    let user = auth::require_user(cx).await?;
    let query = query_params::<HistoryQuery>(cx)?;
    let before = date(&query.before)?;
    let limit = query.limit.unwrap_or(5);
    if !(1..=100).contains(&limit) {
        return Err(bad_request("limit must be between 1 and 100").into());
    }
    let mut periods = data(cx)
        .goal_periods_before(user.id, before, i64::from(limit) + 1)
        .await?;
    let has_more = periods.len() > limit as usize;
    periods.truncate(limit as usize);
    let next = if has_more {
        periods.last().map(|period| period.starts_on)
    } else {
        None
    };
    Ok(Json(HistoryResponse {
        rows: periods
            .into_iter()
            .map(|period| HistoryRow {
                until: period.until,
                period,
            })
            .collect(),
        next,
    }))
}

#[route(PUT "/api/goal-periods")]
#[tracing::instrument(name = "api::goals::save_period", level = "debug", skip_all)]
async fn save_period(cx: &Cx, Json(input): Json<SavePeriodInput>) -> Result<()> {
    let user = auth::require_user(cx).await?;
    let starts_on = date(&input.goals.starts_on)?;
    let previous = input.previous_starts_on.as_deref().map(date).transpose()?;
    let until = input.until.as_deref().map(date).transpose()?;
    let mut replacements = input
        .replace_starts
        .iter()
        .map(|start| date(start))
        .collect::<Result<Vec<_>>>()?;
    replacements.sort();
    let definitions = data(cx).nutrient_definitions().await?;
    let nutrients = validate_goals(&input.goals, &definitions)?;
    let result = data(cx)
        .save_goal_period(
            NewGoalProfile {
                user_id: user.id,
                starts_on,
                daily_burn_kj: input.goals.daily_burn_kcal.map(|value| value * KJ_PER_KCAL),
                food_adjustment_kj: input
                    .goals
                    .food_adjustment_kcal
                    .map(|value| value * KJ_PER_KCAL),
                water_ml: input.goals.water_ml,
                nutrients: &nutrients,
            },
            previous,
            until,
            &replacements,
        )
        .await?;
    match result {
        GoalPeriodWriteResult::Saved => Ok(()),
        GoalPeriodWriteResult::NotFound => Err(not_found().into()),
        GoalPeriodWriteResult::ReplacementRequired => {
            Err(bad_request("Review and confirm the periods being replaced").into())
        }
        GoalPeriodWriteResult::InvalidEnd => {
            Err(bad_request("Until must be a later saved start date").into())
        }
    }
}

#[route(DELETE "/api/goal-periods/{period_start}")]
#[tracing::instrument(name = "api::goals::delete_period", level = "debug", skip_all)]
async fn delete_period(cx: &Cx) -> Result<()> {
    let user = auth::require_user(cx).await?;
    let start = *path_param::<PeriodStart>(cx)?;
    if !data(cx).delete_goal_period(user.id, start).await? {
        return Err(not_found().into());
    }
    Ok(())
}

fn validate_goals(
    input: &SaveGoalsInput,
    definitions: &[NutrientDefinition],
) -> Result<Vec<NewNutrientGoal>> {
    validate_energy(input.daily_burn_kcal, input.food_adjustment_kcal)?;
    if input
        .water_ml
        .is_some_and(|value| !(10..=100_000).contains(&value))
    {
        return Err(bad_request("water goal must be between 10 and 100000 ml").into());
    }

    let definitions_by_code: HashMap<_, _> = definitions
        .iter()
        .map(|definition| (definition.code.as_str(), definition))
        .collect();
    let mut seen = HashSet::new();
    let mut nutrients = Vec::with_capacity(input.nutrients.len());
    for goal in &input.nutrients {
        if !goal.value.is_finite() || goal.value <= 0.0 {
            return Err(bad_request("nutrient goals must be greater than 0").into());
        }
        if !seen.insert(goal.code.as_str()) {
            return Err(bad_request("each nutrient can have only one goal").into());
        }
        let Some(definition) = definitions_by_code.get(goal.code.as_str()) else {
            return Err(bad_request("unknown nutrient").into());
        };
        nutrients.push(NewNutrientGoal {
            nutrient_id: definition.id,
            value: goal.value / definition.display_scale,
        });
    }

    Ok(nutrients)
}

fn validate_energy(daily_burn: Option<f64>, adjustment: Option<f64>) -> Result<()> {
    match (daily_burn, adjustment) {
        (None, None) => Ok(()),
        (Some(burn), Some(adjustment))
            if burn.is_finite()
                && adjustment.is_finite()
                && burn > 0.0
                && burn + adjustment > 0.0 =>
        {
            Ok(())
        }
        _ => Err(
            bad_request("daily burn and adjustment must form a calorie goal greater than 0").into(),
        ),
    }
}

fn response(
    definitions: Vec<NutrientDefinition>,
    profile: Option<(
        crate::data::goals::GoalProfile,
        Vec<crate::data::goals::NutrientGoal>,
    )>,
    totals: Option<DayTotals>,
) -> Goals {
    let progress = totals.map(|totals| progress(&definitions, totals));
    let Some((profile, goals)) = profile else {
        return Goals {
            starts_on: None,
            daily_burn_kcal: None,
            food_adjustment_kcal: None,
            calorie_goal_kcal: None,
            water_ml: None,
            nutrients: definitions
                .into_iter()
                .map(|definition| Nutrient {
                    code: definition.code,
                    name: definition.name,
                    unit: definition.unit,
                    goal: None,
                    show_by_default: definition.show_by_default,
                })
                .collect(),
            progress,
        };
    };
    let values: HashMap<_, _> = goals
        .into_iter()
        .map(|goal| (goal.code, goal.value))
        .collect();
    let daily_burn_kcal = profile.daily_burn_kj.map(|value| value / KJ_PER_KCAL);
    let food_adjustment_kcal = profile.food_adjustment_kj.map(|value| value / KJ_PER_KCAL);

    Goals {
        starts_on: Some(profile.starts_on),
        daily_burn_kcal,
        food_adjustment_kcal,
        calorie_goal_kcal: daily_burn_kcal
            .zip(food_adjustment_kcal)
            .map(|(burn, adjustment)| burn + adjustment),
        water_ml: profile.water_ml,
        nutrients: definitions
            .into_iter()
            .map(|definition| Nutrient {
                goal: values.get(&definition.code).copied(),
                code: definition.code,
                name: definition.name,
                unit: definition.unit,
                show_by_default: definition.show_by_default,
            })
            .collect(),
        progress,
    }
}

fn progress(definitions: &[NutrientDefinition], totals: DayTotals) -> Progress {
    let water_ml = totals.water_ml;
    let totals: HashMap<_, _> = totals
        .nutrients
        .into_iter()
        .map(|total| (total.code.clone(), total))
        .collect();
    let total = |code: &str| {
        totals.get(code).map_or(
            Total {
                eaten: 0.0,
                incomplete: false,
                unknown: false,
            },
            |total| Total {
                eaten: total.value,
                incomplete: total.known_entries < total.total_entries,
                unknown: total.total_entries > 0 && total.known_entries == 0,
            },
        )
    };

    Progress {
        calories: total("energy"),
        water_ml,
        nutrients: definitions
            .iter()
            .map(|definition| NutrientProgress {
                code: definition.code.clone(),
                total: total(&definition.code),
            })
            .collect(),
    }
}

fn data(cx: &Cx) -> &Data {
    app_context(cx)
}

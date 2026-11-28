use super::*;
use sqlx::PgPool;

async fn setup(pool: PgPool) -> Result<(Data, Uuid, Uuid)> {
    let user = Uuid::now_v7();
    let other = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO users (id, issuer, subject)
         VALUES ($1, 'test', 'alice'), ($2, 'test', 'bob')",
    )
    .bind(user)
    .bind(other)
    .execute(&pool)
    .await?;
    Ok((Data { pool }, user, other))
}

#[sqlx::test]
async fn dated_profiles_keep_full_snapshots_and_user_ownership(pool: PgPool) -> Result<()> {
    let (data, user, other) = setup(pool).await?;
    let definitions = data.nutrient_definitions().await?;
    let protein = definitions
        .iter()
        .find(|nutrient| nutrient.code == "protein")
        .unwrap();
    let sodium = definitions
        .iter()
        .find(|nutrient| nutrient.code == "sodium")
        .unwrap();
    let first_day = NaiveDate::from_ymd_opt(2026, 1, 1).unwrap();
    let second_day = NaiveDate::from_ymd_opt(2026, 2, 1).unwrap();

    data.save_goal_period(
        NewGoalProfile {
            user_id: user,
            starts_on: first_day,
            daily_burn_kj: Some(10_041.6),
            food_adjustment_kj: Some(-1_673.6),
            water_ml: Some(2_500),
            nutrients: &[NewNutrientGoal {
                nutrient_id: protein.id,
                value: 120.0,
            }],
        },
        None,
        None,
        &[],
    )
    .await?;
    data.save_goal_period(
        NewGoalProfile {
            user_id: user,
            starts_on: second_day,
            daily_burn_kj: Some(10_041.6),
            food_adjustment_kj: Some(0.0),
            water_ml: Some(3_000),
            nutrients: &[
                NewNutrientGoal {
                    nutrient_id: protein.id,
                    value: 140.0,
                },
                NewNutrientGoal {
                    nutrient_id: sodium.id,
                    value: 2.3,
                },
            ],
        },
        None,
        None,
        &[],
    )
    .await?;

    let january_visible = data.visible_nutrient_definitions(user, first_day).await?;
    let february_visible = data.visible_nutrient_definitions(user, second_day).await?;
    assert!(
        january_visible
            .iter()
            .all(|nutrient| nutrient.show_by_default)
    );
    assert!(
        february_visible
            .iter()
            .any(|nutrient| nutrient.code == "sodium")
    );
    assert!(
        february_visible
            .iter()
            .all(|nutrient| nutrient.show_by_default || nutrient.code == "sodium")
    );

    assert!(
        data.goal_profile(user, first_day.pred_opt().unwrap())
            .await?
            .is_none()
    );
    assert!(data.goal_profile(other, second_day).await?.is_none());

    let (january, january_nutrients) = data
        .goal_profile(user, second_day.pred_opt().unwrap())
        .await?
        .unwrap();
    assert_eq!(january.starts_on, first_day);
    assert_eq!(january.water_ml, Some(2_500));
    assert_eq!(january_nutrients.len(), 1);
    assert_eq!(january_nutrients[0].code, "protein");
    assert_eq!(january_nutrients[0].value, 120.0);

    let (february, february_nutrients) = data.goal_profile(user, second_day).await?.unwrap();
    assert_eq!(february.starts_on, second_day);
    assert_eq!(february.water_ml, Some(3_000));
    assert_eq!(february_nutrients.len(), 2);
    assert_eq!(february_nutrients[0].code, "protein");
    assert_eq!(february_nutrients[0].value, 140.0);
    assert_eq!(february_nutrients[1].code, "sodium");
    assert!((february_nutrients[1].value - 2_300.0).abs() < 0.0001);

    Ok(())
}

#[sqlx::test]
async fn day_totals_use_the_users_local_day_and_keep_missing_nutrients_visible(
    pool: PgPool,
) -> Result<()> {
    let (data, user, other) = setup(pool.clone()).await?;
    let energy = sqlx::query_scalar::<_, i16>("SELECT id FROM nutrients WHERE code = 'energy'")
        .fetch_one(&pool)
        .await?;
    let protein = sqlx::query_scalar::<_, i16>("SELECT id FROM nutrients WHERE code = 'protein'")
        .fetch_one(&pool)
        .await?;
    let first = Uuid::now_v7();
    let missing_energy = Uuid::now_v7();
    let previous_day = Uuid::now_v7();
    let other_user = Uuid::now_v7();

    sqlx::query(
        "INSERT INTO food_entries (
            id, user_id, amount, unit, eaten_at, food_name
         ) VALUES
            ($1, $5, 100, 'g', '2026-01-01 22:30:00+00', 'First'),
            ($2, $5, 100, 'g', '2026-01-02 12:00:00+00', 'Missing energy'),
            ($3, $5, 100, 'g', '2025-12-31 22:30:00+00', 'Previous day'),
            ($4, $6, 100, 'g', '2026-01-02 12:00:00+00', 'Other user')",
    )
    .bind(first)
    .bind(missing_energy)
    .bind(previous_day)
    .bind(other_user)
    .bind(user)
    .bind(other)
    .execute(&pool)
    .await?;
    sqlx::query(
        "INSERT INTO water_entries (id, user_id, amount_ml, consumed_at)
         VALUES
            ($1, $5, 100, '2026-01-01 22:30:00+00'),
            ($2, $5, 200, '2026-01-02 12:00:00+00'),
            ($3, $5, 1000, '2025-12-31 22:30:00+00'),
            ($4, $6, 1000, '2026-01-02 12:00:00+00')",
    )
    .bind(Uuid::now_v7())
    .bind(Uuid::now_v7())
    .bind(Uuid::now_v7())
    .bind(Uuid::now_v7())
    .bind(user)
    .bind(other)
    .execute(&pool)
    .await?;
    sqlx::query(
        "INSERT INTO food_entry_nutrients (food_entry_id, nutrient_id, basis_value)
         VALUES
            ($1, $5, 418.4), ($1, $6, 10),
            ($2, $6, 20),
            ($3, $5, 4184),
            ($4, $5, 4184)",
    )
    .bind(first)
    .bind(missing_energy)
    .bind(previous_day)
    .bind(other_user)
    .bind(energy)
    .bind(protein)
    .execute(&pool)
    .await?;

    let totals = data
        .visible_nutrient_totals(
            user,
            NaiveDate::from_ymd_opt(2026, 1, 2).unwrap(),
            "Europe/Helsinki",
        )
        .await?;
    let energy = totals.iter().find(|total| total.code == "energy").unwrap();
    let protein = totals.iter().find(|total| total.code == "protein").unwrap();

    assert!(totals.iter().any(|total| total.code == "fat"));
    assert!(!totals.iter().any(|total| total.code == "sodium"));
    assert!((energy.value - 100.0).abs() < 0.0001);
    assert_eq!(energy.known_entries, 1);
    assert_eq!(energy.total_entries, 2);
    assert_eq!(protein.value, 30.0);
    assert_eq!(protein.known_entries, 2);
    assert_eq!(protein.total_entries, 2);
    assert_eq!(
        data.water_total(
            user,
            NaiveDate::from_ymd_opt(2026, 1, 2).unwrap(),
            "Europe/Helsinki",
        )
        .await?,
        300
    );

    Ok(())
}

#[sqlx::test]
async fn period_changes_are_confirmed_atomic_and_user_scoped(pool: PgPool) -> Result<()> {
    let (data, user, other) = setup(pool.clone()).await?;
    let january = NaiveDate::from_ymd_opt(2026, 1, 1).unwrap();
    let february = NaiveDate::from_ymd_opt(2026, 2, 1).unwrap();
    let march = NaiveDate::from_ymd_opt(2026, 3, 1).unwrap();
    let april = NaiveDate::from_ymd_opt(2026, 4, 1).unwrap();
    let moved = NaiveDate::from_ymd_opt(2026, 1, 15).unwrap();
    sqlx::query(
        "INSERT INTO goal_profiles (id, user_id, starts_on, water_ml)
         SELECT gen_random_uuid(), $1, starts_on, water_ml
         FROM unnest($2::date[], $3::integer[]) AS periods(starts_on, water_ml)",
    )
    .bind(user)
    .bind([january, february, march, april])
    .bind([1000, 2000, 3000, 4000])
    .execute(&pool)
    .await?;
    data.save_goal_period(
        NewGoalProfile {
            user_id: other,
            starts_on: february,
            daily_burn_kj: None,
            food_adjustment_kj: None,
            water_ml: Some(8000),
            nutrients: &[],
        },
        None,
        None,
        &[],
    )
    .await?;

    let result = data
        .save_goal_period(
            NewGoalProfile {
                user_id: user,
                starts_on: moved,
                daily_burn_kj: None,
                food_adjustment_kj: None,
                water_ml: Some(2500),
                nutrients: &[],
            },
            Some(january),
            Some(april),
            &[],
        )
        .await?;
    assert_eq!(result, GoalPeriodWriteResult::ReplacementRequired);
    assert_eq!(
        data.goal_profile(user, february).await?.unwrap().0.water_ml,
        Some(2000)
    );

    let failed = data
        .save_goal_period(
            NewGoalProfile {
                user_id: user,
                starts_on: moved,
                daily_burn_kj: None,
                food_adjustment_kj: None,
                water_ml: Some(2500),
                nutrients: &[NewNutrientGoal {
                    nutrient_id: -1,
                    value: 100.0,
                }],
            },
            Some(january),
            Some(april),
            &[february, march],
        )
        .await;
    assert!(failed.is_err());
    assert_eq!(
        data.goal_profile(user, january).await?.unwrap().0.water_ml,
        Some(1000)
    );
    assert_eq!(
        data.goal_profile(user, march).await?.unwrap().0.water_ml,
        Some(3000)
    );

    let result = data
        .save_goal_period(
            NewGoalProfile {
                user_id: user,
                starts_on: moved,
                daily_burn_kj: None,
                food_adjustment_kj: None,
                water_ml: Some(2500),
                nutrients: &[],
            },
            Some(january),
            Some(april),
            &[february, march],
        )
        .await?;
    assert_eq!(result, GoalPeriodWriteResult::Saved);
    assert!(data.goal_profile(user, january).await?.is_none());
    assert_eq!(
        data.goal_profile(user, march).await?.unwrap().0.starts_on,
        moved
    );
    assert_eq!(
        data.goal_profile(user, april).await?.unwrap().0.water_ml,
        Some(4000)
    );
    let missing_original = data
        .save_goal_period(
            NewGoalProfile {
                user_id: user,
                starts_on: moved,
                daily_burn_kj: None,
                food_adjustment_kj: None,
                water_ml: Some(9000),
                nutrients: &[],
            },
            Some(february),
            Some(april),
            &[moved],
        )
        .await?;
    assert_eq!(missing_original, GoalPeriodWriteResult::NotFound);
    let other_users_end = data
        .save_goal_period(
            NewGoalProfile {
                user_id: user,
                starts_on: moved,
                daily_burn_kj: None,
                food_adjustment_kj: None,
                water_ml: Some(9000),
                nutrients: &[],
            },
            Some(moved),
            Some(february),
            &[],
        )
        .await?;
    assert_eq!(other_users_end, GoalPeriodWriteResult::InvalidEnd);
    assert!(!data.delete_goal_period(user, february).await?);
    assert_eq!(
        data.goal_profile(other, february)
            .await?
            .unwrap()
            .0
            .water_ml,
        Some(8000)
    );
    assert!(data.delete_goal_period(user, moved).await?);
    assert!(data.goal_profile(user, march).await?.is_none());
    assert_eq!(
        data.goal_profile(user, april).await?.unwrap().0.water_ml,
        Some(4000)
    );
    Ok(())
}

#[sqlx::test]
async fn period_lists_return_current_future_and_paged_history_with_snapshots(
    pool: PgPool,
) -> Result<()> {
    let (data, user, other) = setup(pool.clone()).await?;
    sqlx::query(
        "INSERT INTO goal_profiles (id, user_id, starts_on, water_ml)
         SELECT gen_random_uuid(), $1, day::date, 2500
         FROM generate_series('2026-01-01'::date, '2026-07-01'::date, '1 month') day",
    )
    .bind(user)
    .execute(&pool)
    .await?;
    sqlx::query(
        "INSERT INTO nutrient_goals (goal_profile_id, nutrient_id, value)
         SELECT gp.id, n.id, 1.001 FROM goal_profiles gp CROSS JOIN nutrients n
         WHERE gp.user_id = $1 AND n.code = 'sodium'",
    )
    .bind(user)
    .execute(&pool)
    .await?;
    let date = NaiveDate::from_ymd_opt(2026, 5, 15).unwrap();
    let rows = data.goal_periods_from(user, date).await?;
    assert_eq!(
        rows.iter()
            .map(|row| row.starts_on.to_string())
            .collect::<Vec<_>>(),
        ["2026-05-01", "2026-06-01", "2026-07-01"]
    );
    assert_eq!(
        rows[0].until,
        Some(NaiveDate::from_ymd_opt(2026, 6, 1).unwrap())
    );
    assert_eq!(rows[0].nutrients["sodium"], 1001.0);
    let before = rows[0].starts_on;
    let history = data.goal_periods_before(user, before, 2).await?;
    assert_eq!(
        history
            .iter()
            .map(|row| row.starts_on.to_string())
            .collect::<Vec<_>>(),
        ["2026-04-01", "2026-03-01"]
    );
    let older = data
        .goal_periods_before(user, history[1].starts_on, 2)
        .await?;
    assert_eq!(
        older
            .iter()
            .map(|row| row.starts_on.to_string())
            .collect::<Vec<_>>(),
        ["2026-02-01", "2026-01-01"]
    );
    assert!(data.goal_periods_from(other, date).await?.is_empty());
    assert!(data.goal_periods_before(other, before, 2).await?.is_empty());
    Ok(())
}

mod database;
mod fineli;
mod model;
mod nutrients;
mod off_sync;
mod open_food_facts;

use std::{env, path::PathBuf};

use anyhow::{Context, Result, bail};
use database::{ImportMode, ImportWriter};
use model::{ImportReport, SOURCE_FINELI};
use sqlx::{Connection, PgConnection};
use url::Url;

#[tokio::main]
async fn main() -> Result<()> {
    let command = parse_command(env::args().skip(1).collect())?;
    let database_url = env::var("DATABASE_URL").context("DATABASE_URL is not set")?;
    let mut connection = PgConnection::connect(&database_url).await?;
    sqlx::migrate!().run(&mut connection).await?;

    match command {
        Command::Fineli { directory } => {
            let mut writer = ImportWriter::start(
                &mut connection,
                SOURCE_FINELI,
                ImportMode::Full { snapshot_end: None },
            )
            .await?;
            let report = fineli::import(&directory, &mut writer).await?;
            writer.finish().await?;
            print_report(&report);
            Ok(())
        }
        Command::OffSync {
            index_url,
            countries,
        } => off_sync::sync_deltas(&mut connection, &index_url, &countries).await,
        Command::OffFullSync {
            export_url,
            countries,
        } => off_sync::sync_full(&mut connection, &export_url, &countries).await,
    }
}

enum Command {
    Fineli {
        directory: PathBuf,
    },
    OffSync {
        index_url: Url,
        countries: Vec<String>,
    },
    OffFullSync {
        export_url: Url,
        countries: Vec<String>,
    },
}

fn parse_command(arguments: Vec<String>) -> Result<Command> {
    match arguments.as_slice() {
        [command, directory] if command == "fineli" => Ok(Command::Fineli {
            directory: directory.into(),
        }),
        [command, flags @ .., url] if command == "off-sync" => Ok(Command::OffSync {
            index_url: Url::parse(url)?,
            countries: parse_countries(flags)?,
        }),
        [command, flags @ .., url] if command == "off-full-sync" => Ok(Command::OffFullSync {
            export_url: Url::parse(url)?,
            countries: parse_countries(flags)?,
        }),
        _ => bail!("{USAGE}"),
    }
}

fn parse_countries(flags: &[String]) -> Result<Vec<String>> {
    let countries = flags
        .chunks(2)
        .map(|pair| match pair {
            [flag, country] if flag == "--country" => Some(country.clone()),
            _ => None,
        })
        .collect::<Option<Vec<_>>>();
    match countries {
        Some(countries) if !countries.is_empty() => Ok(countries),
        _ => bail!("{USAGE}"),
    }
}

const USAGE: &str = "usage:
  import-foods fineli DIRECTORY
  import-foods off-sync --country TAG [--country TAG]... INDEX_URL
  import-foods off-full-sync --country TAG [--country TAG]... EXPORT_URL";

fn print_report(report: &ImportReport) {
    let ignored_values = report.ignored_values.values().sum::<u64>();
    let invalid_values = report.invalid_values.values().sum::<u64>();
    let incompatible_values = report.incompatible_values.values().sum::<u64>();
    let unknown_values = report.unknown_values.values().sum::<u64>();
    println!(
        "scanned {} foods; imported {} foods and {} nutrient values; skipped {} for basis, {} for name, and {} for nutrients; ignored {} fields; rejected {} invalid and {} incompatible values; found {} unknown values across {} keys",
        report.scanned_foods,
        report.imported_foods,
        report.imported_values,
        report.skipped_basis,
        report.skipped_names,
        report.skipped_nutrients,
        ignored_values,
        invalid_values,
        incompatible_values,
        unknown_values,
        report.unknown_values.len(),
    );
    for (mapping, count) in &report.mapped_values {
        println!("mapped nutrient: {mapping} ({count})");
    }
    for (key, count) in &report.ignored_values {
        println!("ignored nutrient: {key} ({count})");
    }
    for (key, count) in &report.invalid_values {
        println!("invalid nutrient: {key} ({count})");
    }
    for (key, count) in &report.incompatible_values {
        println!("incompatible nutrient: {key} ({count})");
    }
    for (key, count) in &report.unknown_values {
        println!("unknown nutrient: {key} ({count})");
    }
}

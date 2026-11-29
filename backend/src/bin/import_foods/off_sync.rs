use std::{io, time::Duration};

use anyhow::{Context, Result, bail};
use chrono::DateTime;
use futures_util::TryStreamExt;
use reqwest::{Client, Response, header::LAST_MODIFIED};
use sqlx::PgConnection;
use tokio::io::AsyncBufRead;
use tokio_util::io::StreamReader;
use url::Url;

use crate::{
    database::{ImportMode, ImportWriter, off_cursor},
    model::SOURCE_OFF,
    open_food_facts, print_report,
};

pub async fn sync_full(
    connection: &mut PgConnection,
    export_url: &Url,
    countries: &[String],
) -> Result<()> {
    let response = download(&client()?, export_url).await?;
    let last_modified = response
        .headers()
        .get(LAST_MODIFIED)
        .context("OFF export has no Last-Modified header")?
        .to_str()?
        .to_owned();
    let snapshot_end = DateTime::parse_from_rfc2822(&last_modified)?.timestamp();

    let mut writer = ImportWriter::start(
        connection,
        SOURCE_OFF,
        ImportMode::Full {
            snapshot_end: Some(snapshot_end),
        },
    )
    .await?;
    let report = open_food_facts::import(body(response), countries, &mut writer).await?;
    writer.finish().await?;
    println!("applied OFF export from {last_modified}");
    print_report(&report);
    Ok(())
}

pub async fn sync_deltas(
    connection: &mut PgConnection,
    index_url: &Url,
    countries: &[String],
) -> Result<()> {
    let client = client()?;
    let index = download(&client, index_url).await?.text().await?;
    let deltas = pending_deltas(&index, off_cursor(connection).await?)?;
    if deltas.is_empty() {
        println!("no new OFF deltas");
    }

    for delta in deltas {
        let mut writer = ImportWriter::start(
            connection,
            SOURCE_OFF,
            ImportMode::Delta {
                start: delta.start,
                end: delta.end,
            },
        )
        .await?;
        let response = download(&client, &index_url.join(&delta.name)?).await?;
        let report = open_food_facts::import(body(response), countries, &mut writer).await?;
        writer.finish().await?;
        println!("applied {}", delta.name);
        print_report(&report);
    }
    Ok(())
}

fn client() -> Result<Client> {
    Ok(Client::builder()
        .connect_timeout(Duration::from_secs(30))
        .read_timeout(Duration::from_secs(5 * 60))
        .build()?)
}

async fn download(client: &Client, url: &Url) -> Result<Response> {
    Ok(client.get(url.clone()).send().await?.error_for_status()?)
}

fn body(response: Response) -> impl AsyncBufRead + Unpin {
    StreamReader::new(response.bytes_stream().map_err(io::Error::other))
}

struct Delta {
    name: String,
    start: i64,
    end: i64,
}

fn pending_deltas(index: &str, cursor: Option<i64>) -> Result<Vec<Delta>> {
    let mut deltas = index
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(|name| {
            let range = name
                .strip_prefix("openfoodfacts_products_")
                .and_then(|name| name.strip_suffix(".json.gz"))
                .and_then(|range| range.split_once('_'));
            let Some((start, end)) = range else {
                bail!("unexpected OFF delta file name {name:?}");
            };
            Ok(Delta {
                name: name.to_owned(),
                start: start.parse()?,
                end: end.parse()?,
            })
        })
        .collect::<Result<Vec<_>>>()?;
    deltas.retain(|delta| cursor.is_none_or(|cursor| delta.end > cursor));
    deltas.sort_by_key(|delta| delta.start);
    Ok(deltas)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pending_deltas_skip_applied_ones_and_start_with_the_oldest() {
        let index = "openfoodfacts_products_300_400.json.gz\n\
                     openfoodfacts_products_200_300.json.gz\n\
                     openfoodfacts_products_100_200.json.gz\n";
        let starts = pending_deltas(index, Some(250))
            .unwrap()
            .into_iter()
            .map(|delta| delta.start)
            .collect::<Vec<_>>();
        assert_eq!(starts, [200, 300]);
    }

    #[test]
    fn pending_deltas_reject_unknown_file_names() {
        assert!(pending_deltas("openfoodfacts_products.jsonl.gz", None).is_err());
    }
}

# SheetAI Agent (Chrome Extension, Manifest V3)

SheetAI is a client-side autonomous data agent for Google Sheets that performs a strict **PLAN → EXECUTE → WRITE** loop:

1. **PLAN**: sends your instruction to OpenRouter and gets JSON steps.
2. **EXECUTE**: runs tool steps (`fetch_url`, `parse_json`, `extract_table`, `clean_data`, `map_columns`, `summarize`).
3. **WRITE**: writes processed rows directly to the currently selected location in Google Sheets.

No backend, no database, no login.

## Files

- `manifest.json` – MV3 extension config.
- `background.js` – action click handling and message forwarding.
- `content.js` – Google Sheets DOM integration and write bridge.
- `sidebar.html` – chat-like sidebar UI.
- `styles.css` – dark/light themed styling.
- `sidebar.js` – UI controller, logs, run/stop flow.
- `agent.js` – orchestration engine and planner call.
- `tools.js` – tool implementations.
- `sheets.js` – messaging adapter to sheet content script.

## Installation

1. Download or clone this repository.
2. Open Chrome and go to `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked** and select this folder (`/workspace/sheetAI`).
5. Open any Google Sheet (`https://docs.google.com/spreadsheets/...`).
6. Click the extension icon to toggle the SheetAI sidebar.

## Usage

1. In Google Sheets, select a starting cell where output should be written.
2. In sidebar, paste your OpenRouter API key (`sk-or-...`) and click **Save**.
3. Enter a prompt and click **Run Agent**.
4. Optionally edit generated plan JSON before running.
5. Track status in logs and stop execution with **Stop Execution**.

## Example test prompts

- `Get top 10 crypto prices and put in sheet.`
- `Fetch latest Hacker News front page titles, clean duplicates, and write title + link.`
- `Scrape the first table from https://en.wikipedia.org/wiki/List_of_countries_by_GDP_(nominal) and write top 15 rows.`
- `Get USD to EUR exchange rates from a public API, summarize trend in bullets, and write date/value columns.`

## Tool behavior

- `fetch_url`: Fetches API or webpage text with `fetch`.
- `extract_table`: Parses HTML using `DOMParser` and extracts table/list data.
- `parse_json`: Parses JSON and normalizes common payload shapes.
- `clean_data`: Trims text, handles nulls, removes duplicates.
- `map_columns`: Maps JSON fields to sheet columns and builds tabular rows.
- `summarize`: Calls OpenRouter again to summarize extracted data.
- `write_to_sheet`: Writes rows into Google Sheets starting at selected cell.

## Notes / Production considerations

- Keep prompts explicit to improve planner reliability.
- If a source blocks browser fetch/CORS, use a public API alternative.
- The content script uses Google Sheets DOM interactions (formula bar + key events). If Google updates DOM internals, selectors may need refresh.
- Retry logic is supported per plan step via `"retry": n`.

## Security

- API key is stored only in browser `localStorage` inside extension context.
- No server-side storage or key forwarding is implemented.

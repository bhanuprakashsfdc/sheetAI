import { writeRows } from "./sheets.js";

/** Tool: fetch_url */
export async function fetchUrl({ url, method = "GET", headers = {}, body = null }, context) {
  const response = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : null,
    signal: context.signal
  });

  const contentType = response.headers.get("content-type") || "";
  const text = await response.text();

  if (!response.ok) {
    throw new Error(`fetch_url failed (${response.status}): ${text.slice(0, 200)}`);
  }

  context.lastFetch = {
    url,
    contentType,
    text
  };

  return context.lastFetch;
}

/** Tool: extract_table */
export function extractTable({ selector = "table" }, context) {
  const source = context.lastFetch?.text;
  if (!source) {
    throw new Error("extract_table requires previous HTML from fetch_url.");
  }

  const doc = new DOMParser().parseFromString(source, "text/html");
  const table = doc.querySelector(selector);
  if (!table) {
    const listItems = Array.from(doc.querySelectorAll("li")).map((li) => li.textContent?.trim()).filter(Boolean);
    context.data = listItems.map((value) => ({ value }));
    return context.data;
  }

  const rows = Array.from(table.querySelectorAll("tr")).map((row) =>
    Array.from(row.querySelectorAll("th,td")).map((cell) => cell.textContent?.trim() || "")
  );

  const [header, ...body] = rows;
  context.data = body.map((row) => {
    const obj = {};
    row.forEach((value, idx) => {
      const key = header?.[idx] || `col_${idx + 1}`;
      obj[key] = value;
    });
    return obj;
  });

  return context.data;
}

/** Tool: parse_json */
export function parseJson(_step, context) {
  const raw = context.lastFetch?.text ?? context.raw;
  if (typeof raw !== "string") {
    throw new Error("parse_json expected string payload from fetch_url.");
  }

  const parsed = JSON.parse(raw);
  context.data = normalizeData(parsed);
  return context.data;
}

/** Tool: clean_data */
export function cleanData({ uniqueBy = [] } = {}, context) {
  if (!Array.isArray(context.data)) {
    throw new Error("clean_data expects array data.");
  }

  const cleaned = context.data
    .map((row) => {
      const result = {};
      Object.entries(row || {}).forEach(([key, value]) => {
        if (value == null) {
          result[key] = "";
        } else if (typeof value === "string") {
          result[key] = value.trim();
        } else {
          result[key] = value;
        }
      });
      return result;
    })
    .filter((row) => Object.values(row).some((v) => String(v).trim() !== ""));

  if (uniqueBy.length > 0) {
    const seen = new Set();
    context.data = cleaned.filter((row) => {
      const key = uniqueBy.map((k) => row[k]).join("|");
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
  } else {
    context.data = cleaned;
  }

  return context.data;
}

/** Tool: map_columns */
export function mapColumns({ mapping = {} }, context) {
  if (!Array.isArray(context.data)) {
    throw new Error("map_columns expects array data.");
  }

  const orderedColumns = Object.entries(mapping)
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([field]) => field);

  const headers = orderedColumns.length > 0 ? orderedColumns : Object.keys(context.data[0] || {});
  const mappedRows = context.data.map((row) => headers.map((header) => row?.[header] ?? ""));

  context.outputRows = [headers, ...mappedRows];
  return context.outputRows;
}

/** Tool: write_to_sheet */
export async function writeToSheet({ includeHeaders = true } = {}, context) {
  const rows = context.outputRows || [];
  if (rows.length === 0) {
    throw new Error("write_to_sheet requires map_columns output.");
  }

  const payload = includeHeaders ? rows : rows.slice(1);
  if (payload.length === 0) {
    throw new Error("No data rows to write. Check your data and includeHeaders setting.");
  }
  
  const result = await writeRows(context.tabId, payload, {});
  if (!result?.ok) {
    throw new Error(result?.error || "write_to_sheet failed");
  }

  context.lastWrite = result;
  return result;
}

/** Tool: summarize */
export async function summarize({ instruction = "Summarize the data in 5 bullets." }, context) {
  const summaryPrompt = `${instruction}\n\nData:\n${JSON.stringify(context.data || [], null, 2).slice(0, 10000)}`;
  const summary = await context.callLlm(summaryPrompt, {
    json: false,
    systemPrompt: "You are a concise data analyst. Return plain text only."
  });

  context.summary = summary;
  return summary;
}

function normalizeData(parsed) {
  if (Array.isArray(parsed)) {
    return parsed;
  }
  if (Array.isArray(parsed?.data)) {
    return parsed.data;
  }
  if (Array.isArray(parsed?.results)) {
    return parsed.results;
  }
  return [parsed];
}

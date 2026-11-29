// IBKR Flex Web Service, as pure URL builders and response parsers:
// SendRequest → reference code → GetStatement (repeat while IBKR is still generating).
// The token only ever goes into the request URL to IBKR.
import { textOf } from "./flex-xml.mjs";

export const FLEX_BASE = "https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService";
const RETRYABLE = new Set(["1001", "1004", "1005", "1006", "1007", "1008", "1009", "1018", "1019", "1021"]);

export class FlexError extends Error {
  constructor(code, message) {
    super(`IBKR Flex ${code || "?"}: ${message || "request failed"}`);
    this.code = code;
    this.retryable = RETRYABLE.has(String(code));
  }
}

export const sendUrl = (token, queryId) =>
  `${FLEX_BASE}/SendRequest?t=${encodeURIComponent(token)}&q=${encodeURIComponent(queryId)}&v=3`;

/** @returns {ref, base} for GetStatement */
export function parseSend(xml) {
  if (textOf(xml, "Status") !== "Success") throw new FlexError(textOf(xml, "ErrorCode"), textOf(xml, "ErrorMessage"));
  const ref = textOf(xml, "ReferenceCode");
  const base = textOf(xml, "Url") || `${FLEX_BASE}/GetStatement`;
  if (!ref) throw new FlexError("REF", "no reference code");
  if (!/^https:\/\/[a-z0-9.-]+\.interactivebrokers\.com\//i.test(base)) throw new FlexError("URL", "unexpected statement URL");
  return { ref, base };
}

export const statementUrl = ({ ref, base }, token) =>
  `${base}?t=${encodeURIComponent(token)}&q=${encodeURIComponent(ref)}&v=3`;

/** @returns the statement XML, or null while IBKR is still generating it */
export function parseStatementResponse(xml) {
  if (/<FlexQueryResponse\b/.test(xml)) return xml;
  const code = textOf(xml, "ErrorCode");
  if (code === "1019" || code === "1018") return null;
  throw new FlexError(code, textOf(xml, "ErrorMessage"));
}

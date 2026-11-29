// Synthetic Flex XML for tests. No real account data.
export const pos = (attrs, tag = "OpenPosition") => `<${tag} levelOfDetail="SUMMARY" ${attrs} />`;
const usd = 'currency="USD" fxRateToBase="1.3"';

export const statement = (rows, nav = '<EquitySummaryByReportDateInBase currency="SGD" reportDate="20260105" cash="-26000" total="130000" />', extra = "") =>
  `<FlexQueryResponse queryName="t" type="AF"><FlexStatements count="1"><FlexStatement fromDate="20260105" toDate="20260105">
  <EquitySummaryInBase>${nav}</EquitySummaryInBase>
  <OpenPositions>${rows.join("\n")}</OpenPositions>${extra}
</FlexStatement></FlexStatements></FlexQueryResponse>`;

export const aapl = pos(`${usd} assetCategory="STK" symbol="AAPL" conid="265598" listingExchange="NASDAQ" multiplier="1" reportDate="20260105" position="100" markPrice="200" positionValue="20000"`);

// Mirrors personal-finances/test/ibkr-flex-tests.mjs plus a textbook option.
export const DAILY = statement([
  aapl,
  aapl.replace('levelOfDetail="SUMMARY"', 'levelOfDetail="LOT"'),
  pos(`${usd} assetCategory="STK" symbol="TSLA" listingExchange="NASDAQ" multiplier="1" position="-10" markPrice="400" positionValue="-4000"`),
  pos(`currency="HKD" fxRateToBase="0.1625" assetCategory="STK" symbol="700" listingExchange="SEHK" multiplier="1" position="100" markPrice="400" positionValue="40000"`),
  pos(`${usd} assetCategory="FUT" symbol="MESH6" listingExchange="CME" multiplier="5" position="-1" markPrice="5000" positionValue="-25000"`),
  pos(`${usd} assetCategory="BILL" symbol="B 03/26/26" multiplier="1" position="10000" markPrice="99" positionValue="9900"`),
  pos(`${usd} assetCategory="STK" symbol="TQQQ" listingExchange="NASDAQ" multiplier="1" position="10" markPrice="80" positionValue="800"`),
  pos(`${usd} assetCategory="OPT" symbol="TQQQ  270115C00040000" underlyingSymbol="TQQQ" underlyingListingExchange="NASDAQ" multiplier="100" strike="40" expiry="20270115" putCall="C" position="1" markPrice="42" positionValue="4200"`),
  pos(`${usd} assetCategory="OPT" symbol="AAPL  270115P00150000" underlyingSymbol="AAPL" multiplier="100" strike="150" expiry="20270115" putCall="P" position="-1" markPrice="3" positionValue="-300"`),
  pos(`${usd} assetCategory="OPT" symbol="XYZ   260109C00100000" underlyingSymbol="XYZ" multiplier="100" strike="100" expiry="20260109" putCall="C" position="2" markPrice="0" positionValue="0"`),
  // Textbook: S=100, K=100, T=1y, r=4%, σ=20% → price 9.925, delta N(0.3) = 0.6179
  pos(`currency="SGD" fxRateToBase="1" assetCategory="OPT" symbol="ABC   270105C00100000" underlyingSymbol="ABC" multiplier="100" strike="100" expiry="20270105" putCall="C" position="1" markPrice="9.9250" positionValue="992.50"`),
  pos(`currency="SGD" fxRateToBase="1" assetCategory="CASH" symbol="SGD" position="-26000" markPrice="1" positionValue="-26000"`),
]);

export const SEND_OK = "<FlexStatementResponse><Status>Success</Status><ReferenceCode>REF1</ReferenceCode><Url>https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService/GetStatement</Url></FlexStatementResponse>";
export const IN_PROGRESS = "<FlexStatementResponse><Status>Warn</Status><ErrorCode>1019</ErrorCode><ErrorMessage>Statement generation in progress.</ErrorMessage></FlexStatementResponse>";
export const BAD_TOKEN = "<FlexStatementResponse><Status>Fail</Status><ErrorCode>1012</ErrorCode><ErrorMessage>Token has expired.</ErrorMessage></FlexStatementResponse>";

export function yahooChart(closesByDate) {
  // timestamps at 16:00 New York (UTC-5) on each date
  const dates = Object.keys(closesByDate).sort();
  return {
    chart: {
      result: [{
        meta: { gmtoffset: -18000 },
        timestamp: dates.map((d) => Date.parse(`${d}T21:00:00Z`) / 1000),
        indicators: { quote: [{ close: dates.map((d) => closesByDate[d]) }] },
      }],
    },
  };
}

// Three business days. Day 1: 10 AAPL. Day 2: buys 10 more AAPL and one SPY call.
// Day 3: sells 5 AAPL. A long NKE call expires on day 2 (EAE only, no booked trade).
const navRow = (d, total) => `<EquitySummaryByReportDateInBase currency="USD" reportDate="${d}" cash="0" total="${total}" />`;
export const ppp = (d, attrs) => `<PriorPeriodPosition currency="USD" fxRateToBase="1" date="${d}" ${attrs} />`;
export const AAPL = 'assetCategory="STK" symbol="AAPL" conid="1" multiplier="1"';
const SPYC = 'assetCategory="OPT" symbol="SPY   271217C00400000" conid="2" underlyingSymbol="SPY" multiplier="100" strike="400" expiry="20271217" putCall="C"';
const NKEC = 'assetCategory="OPT" symbol="NKE   260302C00030000" conid="3" underlyingSymbol="NKE" multiplier="100" strike="30" expiry="20260302" putCall="C"';

export const HISTORY = `<FlexQueryResponse><FlexStatements><FlexStatement fromDate="20260226" toDate="20260302">
<EquitySummaryInBase>${navRow("20260226", 10000)}${navRow("20260227", 12000)}${navRow("20260302", 11000)}</EquitySummaryInBase>
<OpenPositions>
  <OpenPosition currency="USD" fxRateToBase="1" levelOfDetail="SUMMARY" ${AAPL} position="15" markPrice="210" positionValue="3150" reportDate="20260302" />
  <OpenPosition currency="USD" fxRateToBase="1" levelOfDetail="SUMMARY" ${SPYC} position="1" markPrice="300" positionValue="30000" reportDate="20260302" />
</OpenPositions>
<PriorPeriodPositions>
  ${ppp("20260226", `${AAPL} price="200" priorMtmPnl="0"`)}
  ${ppp("20260227", `${AAPL} price="205" priorMtmPnl="50"`)}
  ${ppp("20260302", `${AAPL} price="210" priorMtmPnl="100"`)}
  ${ppp("20260227", `${SPYC} price="290" priorMtmPnl="0"`)}
  ${ppp("20260302", `${SPYC} price="300" priorMtmPnl="1000"`)}
  ${ppp("20260226", `${NKEC} price="2" priorMtmPnl="0"`)}
  ${ppp("20260227", `${NKEC} price="3" priorMtmPnl="100"`)}
</PriorPeriodPositions>
<Trades>
  <Trade currency="USD" fxRateToBase="1" levelOfDetail="EXECUTION" ${AAPL} tradeDate="20260227" quantity="10" buySell="BUY" />
  <Trade currency="USD" fxRateToBase="1" levelOfDetail="EXECUTION" ${SPYC} tradeDate="20260226" quantity="1" buySell="BUY" tradePrice="285" />
  <Trade currency="USD" fxRateToBase="1" levelOfDetail="EXECUTION" ${AAPL} tradeDate="20260302" quantity="-5" buySell="SELL" />
  <Trade currency="USD" fxRateToBase="1" levelOfDetail="ORDER" ${AAPL} tradeDate="20260302" quantity="-5" buySell="SELL" />
</Trades>
<OptionEAE>
  <OptionEAE currency="USD" fxRateToBase="1" ${NKEC} date="20260302" transactionType="Expiration" quantity="-1" />
</OptionEAE>
</FlexStatement></FlexStatements></FlexQueryResponse>`;


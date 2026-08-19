const API_BASE_URL = "https://api.frankfurter.dev/v2";

const form = document.querySelector("#converter-form");
const directionSelect = document.querySelector("#conversion-direction");
const rateDateInput = document.querySelector("#rate-date");
const sourceText = document.querySelector("#source-text");
const convertedText = document.querySelector("#converted-text");
const sourceCount = document.querySelector("#source-count");
const copyButton = document.querySelector("#copy-button");
const convertButton = document.querySelector("#convert-button");
const formStatus = document.querySelector("#form-status");
const referenceDate = document.querySelector("#reference-date");

const amountPattern = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
const scalePattern = String.raw`(?:thousand|million|billion|trillion|bn|tn|k|m|b)`;

function createCurrencyPattern() {
  return new RegExp(
    String.raw`(?<![\w])(?:` +
      String.raw`(?:\u20A6\s*|NGN\s*|N\s*)(${amountPattern})(?:\s*(${scalePattern}))?\b(?![\d.,])|` +
      String.raw`(${amountPattern})\s*(${scalePattern})?\s*(?:naira|NGN)\b|` +
      String.raw`(?:\$\s*|USD\s*)(${amountPattern})(?:\s*(${scalePattern}))?\b(?![\d.,])|` +
      String.raw`(${amountPattern})\s*(${scalePattern})?\s*(?:US\s*dollars?|dollars?|USD)\b` +
      String.raw`)`,
    "gi",
  );
}

function getLocalDateString() {
  const now = new Date();
  const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return localDate.toISOString().split("T")[0];
}

function formatDisplayDate(dateString) {
  if (!dateString) return "Latest available";

  return new Intl.DateTimeFormat("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${dateString}T00:00:00Z`));
}

function parseAmount(value) {
  return Number(value.replaceAll(",", ""));
}

function getScaleMultiplier(scale = "") {
  const multipliers = {
    k: 1_000,
    thousand: 1_000,
    m: 1_000_000,
    million: 1_000_000,
    bn: 1_000_000_000,
    b: 1_000_000_000,
    billion: 1_000_000_000,
    tn: 1_000_000_000_000,
    trillion: 1_000_000_000_000,
  };

  return multipliers[scale.toLowerCase()] || 1;
}

function formatNumber(amount) {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatScaledNumber(amount) {
  const scales = [
    { value: 1_000_000_000_000, label: "trillion" },
    { value: 1_000_000_000, label: "billion" },
    { value: 1_000_000, label: "million" },
    { value: 1_000, label: "thousand" },
  ];
  const scale = scales.find((item) => Math.abs(amount) >= item.value);

  if (!scale) return formatNumber(amount);
  return `${formatNumber(amount / scale.value)} ${scale.label}`;
}

function detectCurrencyStyle(originalText) {
  const text = originalText.trim();

  if (/^(?:NGN|USD)(?=\s*\d)/i.test(text)) return "code";
  if (/^(?:\u20A6|N(?=\s*\d)|\$)/i.test(text)) return "symbol";
  return "words";
}

function formatConvertedAmount(amount, currency, style, sourceScale) {
  const number = sourceScale ? formatScaledNumber(amount) : formatNumber(amount);

  if (style === "code") return `${currency} ${number}`;
  if (style === "words") {
    return `${number} ${currency === "USD" ? "US dollars" : "naira"}`;
  }

  return `${currency === "USD" ? "$" : "\u20A6"}${number}`;
}

function getMatchDetails(match) {
  const [
    ,
    prefixedNgn,
    prefixedNgnScale,
    suffixedNgn,
    suffixedNgnScale,
    prefixedUsd,
    prefixedUsdScale,
    suffixedUsd,
    suffixedUsdScale,
  ] = match;
  const amountText =
    prefixedNgn ?? suffixedNgn ?? prefixedUsd ?? suffixedUsd;
  const scale =
    prefixedNgnScale ??
    suffixedNgnScale ??
    prefixedUsdScale ??
    suffixedUsdScale ??
    "";

  return {
    amount: parseAmount(amountText) * getScaleMultiplier(scale),
    currency: prefixedNgn || suffixedNgn ? "NGN" : "USD",
    scale,
    style: detectCurrencyStyle(match[0]),
  };
}

function findNearbyYear(text, match) {
  const currentYear = new Date().getFullYear();
  const matchEnd = match.index + match[0].length;
  const after = text.slice(matchEnd, matchEnd + 60);
  const before = text.slice(Math.max(0, match.index - 70), match.index);

  const afterMatch = after.match(
    /^[^.!?;]{0,45}?\b(?:in|for|during|FY)\s*'?((?:19|20)\d{2})\b/i,
  );
  const beforeMatch = before.match(
    /\b(?:FY\s*)?((?:19|20)\d{2})\b[^.!?;]{0,45}$/i,
  );
  const candidates = [];

  if (afterMatch) {
    candidates.push({
      year: Number(afterMatch[1]),
      distance: afterMatch[0].indexOf(afterMatch[1]),
    });
  }

  if (beforeMatch) {
    const yearPosition = beforeMatch.index + beforeMatch[0].indexOf(beforeMatch[1]);
    candidates.push({
      year: Number(beforeMatch[1]),
      distance: before.length - (yearPosition + beforeMatch[1].length),
    });
  }

  candidates.sort((first, second) => first.distance - second.distance);
  const year = candidates[0]?.year;

  return year >= 2001 && year <= currentYear ? year : null;
}

function getRateDateForYear(year, fallbackDate) {
  if (!year) return fallbackDate;
  return year === new Date().getFullYear() ? "" : `${year}-12-31`;
}

function directionIncludes(currency, direction) {
  return (
    direction === "both" ||
    (direction === "ngn-usd" && currency === "NGN") ||
    (direction === "usd-ngn" && currency === "USD")
  );
}

async function fetchUsdToNgnRate(selectedDate) {
  const today = getLocalDateString();
  const query = new URLSearchParams({ providers: "CBN" });

  if (selectedDate && selectedDate !== today) {
    query.set("date", selectedDate);
  }

  const response = await fetch(
    `${API_BASE_URL}/rate/USD/NGN?${query.toString()}`,
  );

  if (!response.ok) {
    throw new Error(
      response.status === 404
        ? "No CBN reference rate is available for that date."
        : "The exchange rate could not be retrieved. Please try again.",
    );
  }

  const data = await response.json();

  if (!Number.isFinite(data.rate)) {
    throw new Error("Frankfurter returned an invalid exchange rate.");
  }

  return {
    rate: data.rate,
    date: data.date || selectedDate || today,
  };
}

function convertText(text, matches, ratesByDate) {
  let conversionCount = 0;
  let firstConversion = null;
  let cursor = 0;
  let result = "";

  for (const match of matches) {
    const { amount, currency, style, year, rateDate } = match;
    const { rate: usdToNgnRate } = ratesByDate.get(rateDate);

    const targetCurrency = currency === "NGN" ? "USD" : "NGN";
    const convertedAmount =
      currency === "NGN" ? amount / usdToNgnRate : amount * usdToNgnRate;
    const formattedAmount = formatConvertedAmount(
      convertedAmount,
      targetCurrency,
      style,
      match.scale,
    );
    conversionCount += 1;
    firstConversion ??= {
      from: `${amount} ${currency}`,
      to: formattedAmount,
      rate: usdToNgnRate,
      year: year || "fallback date",
    };

    result += text.slice(cursor, match.index);
    result += `${match[0]} (${formattedAmount})`;
    cursor = match.index + match[0].length;
  }

  result += text.slice(cursor);

  const contextualYears = [...new Set(matches.map((match) => match.year).filter(Boolean))];

  if (contextualYears.length > 0) {
    const includesCurrentYear = contextualYears.includes(new Date().getFullYear());
    const note = includesCurrentYear
      ? "Note: Conversions used year-end rates for completed years and the latest available rate for the current year."
      : "Note: Conversions used the year-end rates of the respective years in question.";

    result = `${result.trimEnd()}\n\n${note}`;
  }

  return { result, conversionCount, firstConversion };
}

function setLoading(isLoading) {
  convertButton.disabled = isLoading;
  directionSelect.disabled = isLoading;
  rateDateInput.disabled = isLoading;
  sourceText.readOnly = isLoading;
  convertButton.textContent = isLoading ? "Converting…" : "Convert currencies";
}

function setStatus(message, state = "ready") {
  formStatus.textContent = message;
  formStatus.dataset.state = state;
}

function updateCharacterCount() {
  const count = sourceText.value.length;
  sourceCount.textContent = `${count.toLocaleString()} ${
    count === 1 ? "character" : "characters"
  }`;
}

async function handleSubmit(event) {
  event.preventDefault();

  const text = sourceText.value;
  const direction = directionSelect.value;
  const selectedDate = rateDateInput.value;
  const matches = [...text.matchAll(createCurrencyPattern())]
    .map((match) => ({
      ...match,
      ...getMatchDetails(match),
      year: findNearbyYear(text, match),
    }))
    .filter((match) => directionIncludes(match.currency, direction))
    .map((match) => ({
      ...match,
      rateDate: getRateDateForYear(match.year, selectedDate),
    }));

  convertedText.value = "";
  copyButton.disabled = true;

  if (!text.trim()) {
    setStatus("Paste some text before converting.", "error");
    sourceText.focus();
    return;
  }

  if (matches.length === 0) {
    setStatus("No matching currency amounts were found.", "error");
    return;
  }

  try {
    setLoading(true);
    const rateDates = [...new Set(matches.map((match) => match.rateDate))];
    setStatus(
      `Retrieving ${rateDates.length} exchange ${
        rateDates.length === 1 ? "rate" : "rates"
      }…`,
      "loading",
    );

    const rateResponses = await Promise.all(
      rateDates.map((date) => fetchUsdToNgnRate(date)),
    );
    const ratesByDate = new Map(
      rateDates.map((date, index) => [date, rateResponses[index]]),
    );
    const { result, conversionCount, firstConversion } = convertText(
      text,
      matches,
      ratesByDate,
    );

    convertedText.value = result;
    copyButton.disabled = false;
    referenceDate.textContent = rateDates
      .map((date) => {
        const response = ratesByDate.get(date);
        const year = matches.find((match) => match.rateDate === date)?.year;
        return `${year ? `${year}: ` : ""}${formatDisplayDate(response.date)}`;
      })
      .join("; ");
    setStatus(
      `${conversionCount} ${
        conversionCount === 1 ? "amount" : "amounts"
      } converted.`,
      "success",
    );

    console.log("Currency conversion:", firstConversion);
  } catch (error) {
    setStatus(error.message, "error");
  } finally {
    setLoading(false);
  }
}

async function copyResult() {
  if (!convertedText.value) return;

  try {
    await navigator.clipboard.writeText(convertedText.value);
    setStatus("Converted text copied to the clipboard.", "success");
  } catch {
    convertedText.select();
    const copied = document.execCommand("copy");
    setStatus(
      copied ? "Converted text copied." : "Select and copy the result manually.",
      copied ? "success" : "error",
    );
  }
}

function initializeApp() {
  const today = getLocalDateString();
  rateDateInput.value = today;
  rateDateInput.max = today;
  updateCharacterCount();
}

sourceText.addEventListener("input", updateCharacterCount);
form.addEventListener("submit", handleSubmit);
copyButton.addEventListener("click", copyResult);

initializeApp();

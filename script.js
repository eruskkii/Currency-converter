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

function createCurrencyPattern() {
  return new RegExp(
    String.raw`(?<![\w])(?:` +
      String.raw`(?:\u20A6\s*|NGN\s+)(${amountPattern})|` +
      String.raw`(${amountPattern})\s*(?:naira|NGN)\b|` +
      String.raw`(?:\$\s*|USD\s+)(${amountPattern})|` +
      String.raw`(${amountPattern})\s*(?:US\s*dollars?|dollars?|USD)\b` +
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

function formatCurrency(amount, currency) {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function getMatchDetails(match) {
  const [, prefixedNgn, suffixedNgn, prefixedUsd, suffixedUsd] = match;
  const amountText =
    prefixedNgn ?? suffixedNgn ?? prefixedUsd ?? suffixedUsd;

  return {
    amount: parseAmount(amountText),
    currency: prefixedNgn || suffixedNgn ? "NGN" : "USD",
  };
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

function convertText(text, usdToNgnRate, direction) {
  let conversionCount = 0;
  let firstConversion = null;

  const result = text.replace(createCurrencyPattern(), (...args) => {
    const originalText = args[0];
    const captures = args.slice(0, 5);
    const { amount, currency } = getMatchDetails(captures);

    if (!directionIncludes(currency, direction)) return originalText;

    const targetCurrency = currency === "NGN" ? "USD" : "NGN";
    const convertedAmount =
      currency === "NGN" ? amount / usdToNgnRate : amount * usdToNgnRate;
    const formattedAmount = formatCurrency(convertedAmount, targetCurrency);

    conversionCount += 1;
    firstConversion ??= {
      from: `${amount} ${currency}`,
      to: formattedAmount,
      rate: usdToNgnRate,
    };

    return `${originalText} (${formattedAmount})`;
  });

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
  const matches = [...text.matchAll(createCurrencyPattern())].filter((match) =>
    directionIncludes(getMatchDetails(match).currency, direction),
  );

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
    setStatus("Retrieving the exchange rate…", "loading");

    const { rate, date } = await fetchUsdToNgnRate(selectedDate);
    const { result, conversionCount, firstConversion } = convertText(
      text,
      rate,
      direction,
    );

    convertedText.value = result;
    copyButton.disabled = false;
    referenceDate.textContent = formatDisplayDate(date);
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

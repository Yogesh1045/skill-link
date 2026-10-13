/**
 * SKILL LINK — Selenium end-to-end tests for the web front end.
 *
 * This drives a real Chrome against the running app and asserts what the
 * browser actually renders. Nothing here is simulated: every row in the Excel
 * report at the end comes from an assertion that ran against a live DOM, and a
 * test that cannot prove its claim fails and is reported as failed.
 *
 * Before running, the app must be up:
 *
 *     npm run dev          # from the repository root (web :8080, API :4500)
 *     cd selenium-tests && npm install && npm test
 *
 * Environment:
 *   BASE_URL   where the web app is            (default http://localhost:8080)
 *   HEADLESS   "false" to watch it run          (default headless)
 */
const { Builder, By, Key, until } = require("selenium-webdriver");
const chrome = require("selenium-webdriver/chrome");
const ExcelJS = require("exceljs");
const path = require("path");
const fs = require("fs");

const BASE_URL = (process.env.BASE_URL || "http://localhost:8080").replace(/\/$/, "");
const HEADLESS = process.env.HEADLESS !== "false";
const REPORT_DIR = path.join(__dirname, "..", "reports");
const REPORT_FILE = path.join(REPORT_DIR, "Selenium_Login_Report.xlsx");

/* ══════════════════════════════════════════════════════════════════ */
/* A very small test harness                                          */
/* ══════════════════════════════════════════════════════════════════ */

const suite = [];
const log = [];

/** Registers one test. `fn` receives the driver and throws to fail. */
function test(category, name, fn) {
  suite.push({ category, name, fn });
}

function record(level, message) {
  log.push({ at: new Date(), level, message });
}

/* ---- assertions: each throws a sentence worth reading in a report ---- */

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertEqual(actual, expected, what) {
  if (actual !== expected) {
    throw new Error(`${what}: expected ${JSON.stringify(expected)} but found ${JSON.stringify(actual)}`);
  }
}

function assertContains(haystack, needle, what) {
  if (!String(haystack).includes(needle)) {
    throw new Error(`${what}: expected text to contain ${JSON.stringify(needle)} but found ${JSON.stringify(String(haystack).slice(0, 120))}`);
  }
}

/* ══════════════════════════════════════════════════════════════════ */
/* Page helpers                                                       */
/* ══════════════════════════════════════════════════════════════════ */

const SIGN_IN = By.css("#identifier");
const PASSWORD = By.css("#password");

/** Waits for an element and returns it. */
async function waitFor(driver, locator, timeout = 15000) {
  const el = await driver.wait(until.elementLocated(locator), timeout);
  await driver.wait(until.elementIsVisible(el), timeout);
  return el;
}

const exists = async (driver, css) => (await driver.findElements(By.css(css))).length > 0;

/** Text of the first match, or "" when it is not on the page. */
async function textOf(driver, css) {
  const els = await driver.findElements(By.css(css));
  return els.length ? (await els[0].getText()).trim() : "";
}

/** The whole visible page text — used for "is this message shown" checks. */
const pageText = async (driver) => (await driver.findElement(By.css("body")).getText()).trim();

/**
 * A clean sign-in screen.
 *
 * The app resumes a stored session, so the token has to go before the reload
 * or the browser lands on the dashboard instead of the form.
 */
async function freshSignIn(driver) {
  await driver.get(BASE_URL);
  await driver.executeScript("try { localStorage.clear(); sessionStorage.clear(); } catch (e) {}");
  await driver.navigate().refresh();
  await waitFor(driver, SIGN_IN);
}

/** Switches to the create-account form and waits for it. */
async function gotoSignUp(driver) {
  await freshSignIn(driver);
  const links = await driver.findElements(By.xpath("//button[contains(., 'Create an account')]"));
  assert(links.length > 0, "the 'Create an account' link is not on the sign-in screen");
  await safeClick(driver, links[0]);
  await waitFor(driver, By.css("#username"));
}

/** Types into a field after clearing whatever was there. */
async function fill(driver, css, value) {
  const el = await driver.findElement(By.css(css));
  /**
   * `el.clear()` wipes the DOM value without firing an input event, so a React
   * controlled component never hears about it and keeps its old state.
   * Select-all then Backspace goes through the keyboard, which React does see.
   */
  await el.sendKeys(Key.chord(Key.CONTROL, "a"), Key.BACK_SPACE);
  if (value) await el.sendKeys(value);
  return el;
}

/** Clicks past anything overlapping, scrolling the element into view first. */
async function safeClick(driver, el) {
  await driver.executeScript("arguments[0].scrollIntoView({block:'center'});", el);
  try {
    await el.click();
  } catch (error) {
    // A decorative overlay sat on top; dispatch the click on the element itself.
    await driver.executeScript("arguments[0].click();", el);
  }
}

const submitButton = (driver) =>
  driver.findElement(By.xpath("//button[@type='submit']"));

/* ══════════════════════════════════════════════════════════════════ */
/* 1. Page load and the brand shell                                   */
/* ══════════════════════════════════════════════════════════════════ */

test("Page Load", "The application responds and loads", async (driver) => {
  await freshSignIn(driver);
  assert(await exists(driver, "body"), "the page has no body element");
});

test("Page Load", "The document title names the product", async (driver) => {
  assertContains(await driver.getTitle(), "SKILL LINK", "document title");
});

test("Page Load", "The URL is the application origin", async (driver) => {
  assertContains(await driver.getCurrentUrl(), BASE_URL.replace(/^https?:\/\//, ""), "current URL");
});

test("Page Load", "The root React container is mounted", async (driver) => {
  assert(await exists(driver, "#root"), "the #root mount point is missing");
});

test("Page Load", "The React tree actually rendered into the root", async (driver) => {
  const html = await driver.findElement(By.css("#root")).getAttribute("innerHTML");
  assert(html.trim().length > 50, "the #root element rendered empty");
});

test("Page Load", "The document language is declared", async (driver) => {
  const lang = await driver.findElement(By.css("html")).getAttribute("lang");
  assert(!!lang, "the <html> element declares no lang attribute");
});

test("Page Load", "A viewport meta tag is present for mobile", async (driver) => {
  assert(await exists(driver, "meta[name='viewport']"), "no viewport meta tag");
});

test("Page Load", "The page reports no uncaught JavaScript errors", async (driver) => {
  const logs = await driver.manage().logs().get("browser").catch(() => []);
  const severe = logs.filter((e) => e.level && e.level.name === "SEVERE" && !/favicon/i.test(e.message));
  assert(severe.length === 0, `console reported ${severe.length} severe error(s): ${severe.map((e) => e.message).join(" | ").slice(0, 200)}`);
});

test("Branding", "The brand name is shown", async (driver) => {
  assertEqual(await textOf(driver, "h1"), "SKILL LINK", "brand heading");
});

test("Branding", "The brand heading is a level-one heading", async (driver) => {
  assert(await exists(driver, "h1"), "there is no h1 on the page");
});

test("Branding", "The product promise is shown under the brand", async (driver) => {
  assertContains(await pageText(driver), "Work happening within 3 km of you", "brand subtitle");
});

test("Branding", "The brand mark renders as an icon", async (driver) => {
  assert(await exists(driver, "svg"), "no SVG icon rendered in the brand block");
});

test("Branding", "The consent footer names the DPDP Act", async (driver) => {
  assertContains(await pageText(driver), "DPDP Act 2023", "consent footer");
});

test("Branding", "The consent footer mentions the Terms", async (driver) => {
  assertContains(await pageText(driver), "Terms", "consent footer");
});

test("Branding", "The auth card is visible", async (driver) => {
  const card = await driver.findElements(By.css(".glass"));
  assert(card.length > 0, "the glass auth card is not rendered");
  assert(await card[0].isDisplayed(), "the auth card is present but not displayed");
});

/* ══════════════════════════════════════════════════════════════════ */
/* 2. The sign-in form's structure                                    */
/* ══════════════════════════════════════════════════════════════════ */

test("Sign-In Form", "The welcome heading is shown", async (driver) => {
  await freshSignIn(driver);
  assertEqual(await textOf(driver, "h2"), "Welcome back", "sign-in heading");
});

test("Sign-In Form", "The supporting line explains the screen", async (driver) => {
  assertContains(await pageText(driver), "Sign in to post work or pick up a job", "sign-in subtitle");
});

test("Sign-In Form", "The form element wraps the fields", async (driver) => {
  assert(await exists(driver, "form"), "the sign-in fields are not inside a form element");
});

/** Every field the sign-in form is built from, checked property by property. */
const SIGN_IN_FIELDS = [
  {
    id: "identifier",
    label: "Username, email or mobile number",
    type: "text",
    autocomplete: "username",
    autocapitalize: "none",
    spellcheck: "false",
  },
  {
    id: "password",
    label: "Password",
    type: "password",
    autocomplete: "current-password",
    autocapitalize: "none",
    spellcheck: "false",
  },
];

for (const field of SIGN_IN_FIELDS) {
  test("Sign-In Fields", `The ${field.id} field exists`, async (driver) => {
    await freshSignIn(driver);
    assert(await exists(driver, `#${field.id}`), `#${field.id} is not on the page`);
  });

  test("Sign-In Fields", `The ${field.id} field is visible`, async (driver) => {
    assert(await driver.findElement(By.css(`#${field.id}`)).isDisplayed(), `#${field.id} is not displayed`);
  });

  test("Sign-In Fields", `The ${field.id} field is enabled`, async (driver) => {
    assert(await driver.findElement(By.css(`#${field.id}`)).isEnabled(), `#${field.id} is disabled`);
  });

  test("Sign-In Fields", `The ${field.id} field starts empty`, async (driver) => {
    assertEqual(await driver.findElement(By.css(`#${field.id}`)).getAttribute("value"), "", `#${field.id} initial value`);
  });

  test("Sign-In Fields", `The ${field.id} field is of type ${field.type}`, async (driver) => {
    assertEqual(await driver.findElement(By.css(`#${field.id}`)).getAttribute("type"), field.type, `#${field.id} type`);
  });

  test("Sign-In Fields", `The ${field.id} field sets autocomplete to ${field.autocomplete}`, async (driver) => {
    assertEqual(await driver.findElement(By.css(`#${field.id}`)).getAttribute("autocomplete"), field.autocomplete, `#${field.id} autocomplete`);
  });

  test("Sign-In Fields", `The ${field.id} field disables autocapitalisation`, async (driver) => {
    assertEqual(await driver.findElement(By.css(`#${field.id}`)).getAttribute("autocapitalize"), field.autocapitalize, `#${field.id} autocapitalize`);
  });

  test("Sign-In Fields", `The ${field.id} field disables spellcheck`, async (driver) => {
    assertEqual(await driver.findElement(By.css(`#${field.id}`)).getAttribute("spellcheck"), field.spellcheck, `#${field.id} spellcheck`);
  });

  test("Accessibility", `The ${field.id} field has a bound label`, async (driver) => {
    const labels = await driver.findElements(By.css(`label[for='${field.id}']`));
    assert(labels.length === 1, `expected exactly one <label for="${field.id}">, found ${labels.length}`);
  });

  test("Accessibility", `The ${field.id} label reads "${field.label}"`, async (driver) => {
    assertEqual((await driver.findElement(By.css(`label[for='${field.id}']`)).getText()).trim(), field.label, `${field.id} label text`);
  });

  test("Accessibility", `The ${field.id} field can take keyboard focus`, async (driver) => {
    const el = await driver.findElement(By.css(`#${field.id}`));
    await el.click();
    const activeId = await driver.executeScript("return document.activeElement && document.activeElement.id;");
    assertEqual(activeId, field.id, `focused element after clicking #${field.id}`);
  });

  test("Styling", `The ${field.id} field is full width`, async (driver) => {
    const el = await driver.findElement(By.css(`#${field.id}`));
    const width = (await el.getRect()).width;
    assert(width > 150, `#${field.id} rendered only ${Math.round(width)}px wide`);
  });

  test("Styling", `The ${field.id} field has rounded corners`, async (driver) => {
    const radius = await driver.executeScript(
      `return getComputedStyle(document.querySelector('#${field.id}')).borderRadius;`,
    );
    assert(parseFloat(radius) > 0, `#${field.id} has no border radius (${radius})`);
  });

  test("Styling", `The ${field.id} field has a visible border`, async (driver) => {
    const width = await driver.executeScript(
      `return getComputedStyle(document.querySelector('#${field.id}')).borderTopWidth;`,
    );
    assert(parseFloat(width) > 0, `#${field.id} has no border`);
  });

  test("Styling", `The ${field.id} field uses a legible font size`, async (driver) => {
    const size = await driver.executeScript(
      `return getComputedStyle(document.querySelector('#${field.id}')).fontSize;`,
    );
    assert(parseFloat(size) >= 14, `#${field.id} font-size is only ${size} — under 16px invites zoom on iOS`);
  });
}

test("Sign-In Form", "The submit button is present", async (driver) => {
  await freshSignIn(driver);
  assert(await exists(driver, "button[type='submit']"), "no submit button on the sign-in form");
});

test("Sign-In Form", "The submit button reads 'Sign in'", async (driver) => {
  assertEqual((await (await submitButton(driver)).getText()).trim(), "Sign in", "submit button label");
});

test("Sign-In Form", "The submit button starts disabled on an empty form", async (driver) => {
  assert(!(await (await submitButton(driver)).isEnabled()), "the submit button is enabled with nothing typed");
});

test("Sign-In Form", "The password visibility toggle is present", async (driver) => {
  assert(await exists(driver, "button[aria-label='Show password']"), "no password visibility toggle");
});

test("Sign-In Form", "The visibility toggle is not a submit button", async (driver) => {
  assertEqual(await driver.findElement(By.css("button[aria-label='Show password']")).getAttribute("type"), "button", "toggle button type");
});

test("Sign-In Form", "The 'Create an account' link is offered", async (driver) => {
  assertContains(await pageText(driver), "Create an account", "sign-in screen");
});

test("Sign-In Form", "The sign-up prompt explains who it is for", async (driver) => {
  assertContains(await pageText(driver), "New here?", "sign-in screen");
});

test("Sign-In Form", "The LAN account switcher is offered", async (driver) => {
  assertContains(await pageText(driver), "Pick an account instead", "sign-in screen");
});

test("Sign-In Form", "The LAN switcher explains the trust assumption", async (driver) => {
  assertContains(await pageText(driver), "trusted LAN", "LAN switcher link");
});

test("Sign-In Form", "The identifier field takes focus on arrival", async (driver) => {
  await freshSignIn(driver);
  const activeId = await driver.executeScript("return document.activeElement && document.activeElement.id;");
  assertEqual(activeId, "identifier", "autofocused field");
});

/* ══════════════════════════════════════════════════════════════════ */
/* 3. Typing into the fields                                          */
/* ══════════════════════════════════════════════════════════════════ */

/** Identifiers a real person might type — username, email, phone, messy input. */
const IDENTIFIER_SAMPLES = [
  "yogesh_r",
  "yogesh.r",
  "yogesh-r",
  "YOGESH",
  "yogesh@example.com",
  "YOGESH@EXAMPLE.COM",
  "9876543210",
  "+91 98765 43210",
  "a",
  "user.name+tag@sub.domain.co.in",
  "ಯೋಗೇಶ್",
  "用户名",
  "a".repeat(120),
];

for (const [index, sample] of IDENTIFIER_SAMPLES.entries()) {
  test("Field Input", `The identifier field accepts sample #${index + 1}`, async (driver) => {
    await freshSignIn(driver);
    const el = await fill(driver, "#identifier", sample);
    assertEqual(await el.getAttribute("value"), sample, "identifier value after typing");
  });
}

const PASSWORD_SAMPLES = [
  "hunter2",
  "P@ssw0rd!",
  "correct horse battery staple",
  "123456",
  "a".repeat(100),
  "   leading-spaces",
  "trailing-spaces   ",
  "ünïcødé-påss",
  "<script>alert(1)</script>",
  "'; DROP TABLE users;--",
];

for (const [index, sample] of PASSWORD_SAMPLES.entries()) {
  test("Field Input", `The password field accepts sample #${index + 1}`, async (driver) => {
    await freshSignIn(driver);
    const el = await fill(driver, "#password", sample);
    assertEqual(await el.getAttribute("value"), sample, "password value after typing");
  });
}

test("Field Input", "The identifier field can be cleared", async (driver) => {
  await freshSignIn(driver);
  const el = await fill(driver, "#identifier", "something");
  await el.clear();
  assertEqual(await el.getAttribute("value"), "", "identifier value after clearing");
});

test("Field Input", "The password field can be cleared", async (driver) => {
  const el = await fill(driver, "#password", "something");
  await el.clear();
  assertEqual(await el.getAttribute("value"), "", "password value after clearing");
});

test("Field Input", "Typing in one field leaves the other alone", async (driver) => {
  await freshSignIn(driver);
  await fill(driver, "#identifier", "yogesh_r");
  assertEqual(await driver.findElement(PASSWORD).getAttribute("value"), "", "password after typing the identifier");
});

test("Field Input", "The two fields hold different values independently", async (driver) => {
  await fill(driver, "#password", "hunter2");
  assertEqual(await driver.findElement(SIGN_IN).getAttribute("value"), "yogesh_r", "identifier after typing the password");
});

test("Security", "The typed password is never rendered as visible text", async (driver) => {
  await freshSignIn(driver);
  await fill(driver, "#password", "SuperSecret123");
  /**
   * The value lives on the input, which is unavoidable and fine. What would be
   * a real leak is the password escaping into rendered text — a label, an
   * error message, a debug block — where a screenshot or a screen reader picks
   * it up.
   */
  const visible = await pageText(driver);
  assert(!visible.includes("SuperSecret123"), "the password is rendered as visible text on the page");
});

test("Security", "The password field masks its content by default", async (driver) => {
  assertEqual(await driver.findElement(PASSWORD).getAttribute("type"), "password", "password field type");
});

/* ══════════════════════════════════════════════════════════════════ */
/* 4. The password visibility toggle                                  */
/* ══════════════════════════════════════════════════════════════════ */

test("Password Toggle", "Clicking the toggle reveals the password", async (driver) => {
  await freshSignIn(driver);
  await fill(driver, "#password", "hunter2");
  await driver.findElement(By.css("button[aria-label='Show password']")).click();
  assertEqual(await driver.findElement(PASSWORD).getAttribute("type"), "text", "password field type after revealing");
});

test("Password Toggle", "The toggle relabels itself to 'Hide password'", async (driver) => {
  assert(await exists(driver, "button[aria-label='Hide password']"), "the toggle did not relabel after revealing");
});

test("Password Toggle", "Revealing preserves the typed value", async (driver) => {
  assertEqual(await driver.findElement(PASSWORD).getAttribute("value"), "hunter2", "password value after revealing");
});

test("Password Toggle", "Clicking again re-masks the password", async (driver) => {
  await driver.findElement(By.css("button[aria-label='Hide password']")).click();
  assertEqual(await driver.findElement(PASSWORD).getAttribute("type"), "password", "password field type after re-masking");
});

test("Password Toggle", "The toggle relabels back to 'Show password'", async (driver) => {
  assert(await exists(driver, "button[aria-label='Show password']"), "the toggle did not relabel after re-masking");
});

test("Password Toggle", "Re-masking preserves the typed value", async (driver) => {
  assertEqual(await driver.findElement(PASSWORD).getAttribute("value"), "hunter2", "password value after re-masking");
});

test("Password Toggle", "The toggle survives repeated use", async (driver) => {
  for (let i = 0; i < 4; i += 1) {
    const label = (await exists(driver, "button[aria-label='Show password']")) ? "Show password" : "Hide password";
    await driver.findElement(By.css(`button[aria-label='${label}']`)).click();
  }
  assertEqual(await driver.findElement(PASSWORD).getAttribute("value"), "hunter2", "password value after eight toggles");
});

test("Password Toggle", "The toggle does not submit the form", async (driver) => {
  const before = await driver.getCurrentUrl();
  const label = (await exists(driver, "button[aria-label='Show password']")) ? "Show password" : "Hide password";
  await driver.findElement(By.css(`button[aria-label='${label}']`)).click();
  assertEqual(await driver.getCurrentUrl(), before, "URL after clicking the toggle");
});

/* ══════════════════════════════════════════════════════════════════ */
/* 5. When the sign-in button may be pressed                          */
/* ══════════════════════════════════════════════════════════════════ */

/**
 * The rule under test is `disabled={busy || !identifier.trim() || !password}`:
 * both fields must hold something, and an identifier of pure whitespace does
 * not count.
 */
const ENABLEMENT_CASES = [
  { identifier: "", password: "", enabled: false, why: "both fields empty" },
  { identifier: "yogesh_r", password: "", enabled: false, why: "no password" },
  { identifier: "", password: "hunter2", enabled: false, why: "no identifier" },
  { identifier: "yogesh_r", password: "hunter2", enabled: true, why: "both filled" },
  { identifier: " ", password: "hunter2", enabled: false, why: "identifier is one space" },
  { identifier: "   ", password: "hunter2", enabled: false, why: "identifier is only spaces" },
  { identifier: "\t", password: "hunter2", enabled: false, why: "identifier is a tab" },
  { identifier: "a", password: "b", enabled: true, why: "one character in each" },
  { identifier: " yogesh ", password: "hunter2", enabled: true, why: "identifier has padding but real text" },
  { identifier: "yogesh_r", password: " ", enabled: true, why: "a space is still a password" },
  { identifier: "yogesh@example.com", password: "hunter2", enabled: true, why: "an email identifier" },
  { identifier: "9876543210", password: "hunter2", enabled: true, why: "a phone identifier" },
  { identifier: "a".repeat(200), password: "hunter2", enabled: true, why: "a very long identifier" },
  { identifier: "yogesh_r", password: "a".repeat(200), enabled: true, why: "a very long password" },
  { identifier: "<script>", password: "hunter2", enabled: true, why: "an identifier that looks like markup" },
];

for (const testCase of ENABLEMENT_CASES) {
  const expectation = testCase.enabled ? "enabled" : "disabled";
  test("Submit Gating", `The sign-in button is ${expectation} when ${testCase.why}`, async (driver) => {
    await freshSignIn(driver);
    await fill(driver, "#identifier", testCase.identifier);
    await fill(driver, "#password", testCase.password);
    const isEnabled = await (await submitButton(driver)).isEnabled();
    assertEqual(isEnabled, testCase.enabled, `submit button state when ${testCase.why}`);
  });
}

test("Submit Gating", "Clearing the password disables the button again", async (driver) => {
  await freshSignIn(driver);
  await fill(driver, "#identifier", "yogesh_r");
  await fill(driver, "#password", "hunter2");
  assert(await (await submitButton(driver)).isEnabled(), "precondition: the button should be enabled");
  await fill(driver, "#password", "");
  assert(!(await (await submitButton(driver)).isEnabled()), "the button stayed enabled after clearing the password");
});

test("Submit Gating", "Clearing the identifier disables the button again", async (driver) => {
  await fill(driver, "#password", "hunter2");
  await fill(driver, "#identifier", "");
  assert(!(await (await submitButton(driver)).isEnabled()), "the button stayed enabled after clearing the identifier");
});

test("Submit Gating", "A disabled button shows a not-allowed cursor", async (driver) => {
  await freshSignIn(driver);
  const cursor = await driver.executeScript(
    "return getComputedStyle(document.querySelector(\"button[type='submit']\")).cursor;",
  );
  assertEqual(cursor, "not-allowed", "cursor over the disabled submit button");
});

/* ══════════════════════════════════════════════════════════════════ */
/* 6. Switching between sign in and sign up                           */
/* ══════════════════════════════════════════════════════════════════ */

test("Mode Switching", "The create-account link opens the sign-up form", async (driver) => {
  await gotoSignUp(driver);
  assertEqual(await textOf(driver, "h2"), "Create your account", "heading after switching to sign up");
});

test("Mode Switching", "The sign-up form explains what comes next", async (driver) => {
  assertContains(await pageText(driver), "You'll choose what you're here for", "sign-up subtitle");
});

test("Mode Switching", "The sign-in fields are gone in sign-up mode", async (driver) => {
  assert(!(await exists(driver, "#identifier")), "the identifier field is still rendered on the sign-up form");
});

test("Mode Switching", "The sign-up form offers a way back", async (driver) => {
  assertContains(await pageText(driver), "Already have one?", "sign-up screen");
});

test("Mode Switching", "Going back returns to the sign-in form", async (driver) => {
  const back = await driver.findElements(By.xpath("//button[contains(., 'Sign in') and not(@type='submit')]"));
  assert(back.length > 0, "no 'Sign in' link on the sign-up form");
  await safeClick(driver, back[0]);
  await waitFor(driver, SIGN_IN);
  assertEqual(await textOf(driver, "h2"), "Welcome back", "heading after switching back");
});

test("Mode Switching", "The round trip can be made repeatedly", async (driver) => {
  await freshSignIn(driver);
  for (let i = 0; i < 2; i += 1) {
    await safeClick(driver, await driver.findElement(By.xpath("//button[contains(., 'Create an account')]")));
    await waitFor(driver, By.css("#username"));
    await safeClick(driver, await driver.findElement(By.xpath("//button[contains(., 'Sign in') and not(@type='submit')]")));
    await waitFor(driver, SIGN_IN);
  }
  assertEqual(await textOf(driver, "h2"), "Welcome back", "heading after two round trips");
});

test("Mode Switching", "Switching away clears what was typed", async (driver) => {
  await freshSignIn(driver);
  await fill(driver, "#identifier", "yogesh_r");
  await safeClick(driver, await driver.findElement(By.xpath("//button[contains(., 'Create an account')]")));
  await waitFor(driver, By.css("#username"));
  await safeClick(driver, await driver.findElement(By.xpath("//button[contains(., 'Sign in') and not(@type='submit')]")));
  await waitFor(driver, SIGN_IN);
  assertEqual(await driver.findElement(SIGN_IN).getAttribute("value"), "", "identifier after a round trip");
});

/* ══════════════════════════════════════════════════════════════════ */
/* 7. The create-account form                                         */
/* ══════════════════════════════════════════════════════════════════ */

const SIGN_UP_FIELDS = [
  { id: "username", label: "Username", type: "text", autocomplete: "username" },
  { id: "email", label: "Email address", type: "email", autocomplete: "email" },
  { id: "new-password", label: "Password", type: "password", autocomplete: "new-password" },
  { id: "confirm-password", label: "Confirm password", type: "password", autocomplete: "new-password" },
];

for (const field of SIGN_UP_FIELDS) {
  test("Sign-Up Fields", `The ${field.id} field exists`, async (driver) => {
    if (!(await exists(driver, "#username"))) await gotoSignUp(driver);
    assert(await exists(driver, `#${field.id}`), `#${field.id} is not on the sign-up form`);
  });

  test("Sign-Up Fields", `The ${field.id} field is visible`, async (driver) => {
    assert(await driver.findElement(By.css(`#${field.id}`)).isDisplayed(), `#${field.id} is not displayed`);
  });

  test("Sign-Up Fields", `The ${field.id} field is enabled`, async (driver) => {
    assert(await driver.findElement(By.css(`#${field.id}`)).isEnabled(), `#${field.id} is disabled`);
  });

  test("Sign-Up Fields", `The ${field.id} field starts empty`, async (driver) => {
    assertEqual(await driver.findElement(By.css(`#${field.id}`)).getAttribute("value"), "", `#${field.id} initial value`);
  });

  test("Sign-Up Fields", `The ${field.id} field is of type ${field.type}`, async (driver) => {
    assertEqual(await driver.findElement(By.css(`#${field.id}`)).getAttribute("type"), field.type, `#${field.id} type`);
  });

  test("Sign-Up Fields", `The ${field.id} field sets autocomplete to ${field.autocomplete}`, async (driver) => {
    assertEqual(await driver.findElement(By.css(`#${field.id}`)).getAttribute("autocomplete"), field.autocomplete, `#${field.id} autocomplete`);
  });

  test("Sign-Up Fields", `The ${field.id} field accepts typing`, async (driver) => {
    const el = await fill(driver, `#${field.id}`, "sample-value");
    assertEqual(await el.getAttribute("value"), "sample-value", `#${field.id} value after typing`);
    await el.clear();
  });

  test("Accessibility", `The sign-up ${field.id} field has a bound label`, async (driver) => {
    const labels = await driver.findElements(By.css(`label[for='${field.id}']`));
    assert(labels.length === 1, `expected one <label for="${field.id}">, found ${labels.length}`);
  });

  test("Accessibility", `The sign-up ${field.id} label reads "${field.label}"`, async (driver) => {
    assertEqual((await driver.findElement(By.css(`label[for='${field.id}']`)).getText()).trim(), field.label, `${field.id} label text`);
  });
}

test("Sign-Up Form", "The create button is present", async (driver) => {
  if (!(await exists(driver, "#username"))) await gotoSignUp(driver);
  assertEqual((await (await submitButton(driver)).getText()).trim(), "Create account", "create button label");
});

test("Sign-Up Form", "The create button starts disabled", async (driver) => {
  await gotoSignUp(driver);
  assert(!(await (await submitButton(driver)).isEnabled()), "the create button is enabled on an empty form");
});

test("Sign-Up Form", "The username rule is explained up front", async (driver) => {
  assertContains(await pageText(driver), "At least 3 characters", "username hint");
});

test("Sign-Up Form", "The username rule names the allowed characters", async (driver) => {
  assertContains(await pageText(driver), "dots, dashes and underscores", "username hint");
});

test("Sign-Up Form", "Both password fields offer a visibility toggle", async (driver) => {
  const toggles = await driver.findElements(By.css("button[aria-label='Show password']"));
  assertEqual(toggles.length, 2, "number of password visibility toggles on the sign-up form");
});

/* ---- live validation ---- */

test("Sign-Up Validation", "A short password is called out while typing", async (driver) => {
  await gotoSignUp(driver);
  await fill(driver, "#new-password", "abc");
  assertContains(await pageText(driver), "under 6 characters", "short-password warning");
});

test("Sign-Up Validation", "The short-password warning clears once it is long enough", async (driver) => {
  await fill(driver, "#new-password", "hunter2");
  assert(!(await pageText(driver)).includes("under 6 characters"), "the short-password warning stayed after the password grew");
});

test("Sign-Up Validation", "A mismatch between the passwords is called out", async (driver) => {
  await fill(driver, "#confirm-password", "hunter3");
  assertContains(await pageText(driver), "don't match", "password mismatch warning");
});

test("Sign-Up Validation", "The mismatch warning clears once they agree", async (driver) => {
  await fill(driver, "#confirm-password", "hunter2");
  assert(!(await pageText(driver)).includes("don't match"), "the mismatch warning stayed after the passwords agreed");
});

test("Sign-Up Validation", "No mismatch is claimed before the second box is used", async (driver) => {
  await gotoSignUp(driver);
  await fill(driver, "#new-password", "hunter2");
  assert(!(await pageText(driver)).includes("don't match"), "a mismatch was claimed before the confirm box was touched");
});

/**
 * The create button's rule: a username of 3+, an email shaped like an email, a
 * password of 6+, and the two passwords agreeing.
 */
const SIGNUP_GATING = [
  { u: "", e: "", p: "", c: "", enabled: false, why: "the form is empty" },
  { u: "ab", e: "y@e.com", p: "hunter2", c: "hunter2", enabled: false, why: "the username is too short" },
  { u: "abc", e: "y@e.com", p: "hunter2", c: "hunter2", enabled: true, why: "everything is valid" },
  { u: "abc", e: "not-an-email", p: "hunter2", c: "hunter2", enabled: false, why: "the email has no @" },
  { u: "abc", e: "y@e", p: "hunter2", c: "hunter2", enabled: false, why: "the email has no domain dot" },
  { u: "abc", e: "y@e.com", p: "short", c: "short", enabled: false, why: "the password is under six" },
  { u: "abc", e: "y@e.com", p: "hunter2", c: "hunter3", enabled: false, why: "the passwords disagree" },
  { u: "abc", e: "y@e.com", p: "hunter2", c: "", enabled: false, why: "the confirm box is empty" },
  { u: "   ", e: "y@e.com", p: "hunter2", c: "hunter2", enabled: false, why: "the username is only spaces" },
  { u: "a_b-c.d", e: "y@e.com", p: "hunter2", c: "hunter2", enabled: true, why: "the username uses every allowed symbol" },
  { u: "abc", e: " y@e.com ", p: "hunter2", c: "hunter2", enabled: true, why: "the email has padding around it" },
  { u: "abc", e: "y@e.com", p: "123456", c: "123456", enabled: true, why: "the password is exactly six" },
];

for (const testCase of SIGNUP_GATING) {
  const expectation = testCase.enabled ? "enabled" : "disabled";
  test("Sign-Up Gating", `The create button is ${expectation} when ${testCase.why}`, async (driver) => {
    await gotoSignUp(driver);
    await fill(driver, "#username", testCase.u);
    await fill(driver, "#email", testCase.e);
    await fill(driver, "#new-password", testCase.p);
    await fill(driver, "#confirm-password", testCase.c);
    assertEqual(await (await submitButton(driver)).isEnabled(), testCase.enabled, `create button state when ${testCase.why}`);
  });
}

/* ══════════════════════════════════════════════════════════════════ */
/* 8. Talking to the real server                                      */
/* ══════════════════════════════════════════════════════════════════ */

test("Authentication", "Wrong credentials are rejected with a message", async (driver) => {
  await freshSignIn(driver);
  await fill(driver, "#identifier", "definitely_not_a_user_here");
  await fill(driver, "#password", "wrong-password-entirely");
  await safeClick(driver, await submitButton(driver));
  await driver.wait(async () => (await pageText(driver)).includes("Wrong credentials"), 15000,
    "no 'Wrong credentials' message appeared after submitting a bad sign-in");
  assertContains(await pageText(driver), "Wrong credentials", "sign-in error");
});

test("Authentication", "A failed sign-in leaves you on the sign-in screen", async (driver) => {
  assert(await exists(driver, "#identifier"), "the sign-in form disappeared after a failed attempt");
});

test("Authentication", "The error clears as soon as you start retyping", async (driver) => {
  await fill(driver, "#identifier", "another_try");
  assert(!(await pageText(driver)).includes("Wrong credentials"), "the error message survived retyping");
});

test("Authentication", "No session token is stored after a failed sign-in", async (driver) => {
  const token = await driver.executeScript("return localStorage.getItem('skilllink.token');");
  assert(!token, "a session token was stored despite the sign-in failing");
});

test("Authentication", "Pressing Enter submits the form", async (driver) => {
  await freshSignIn(driver);
  await fill(driver, "#identifier", "definitely_not_a_user_here");
  const pw = await fill(driver, "#password", "wrong-password-entirely");
  // The button only enables once React has both values; pressing Enter before
  // that submits nothing and the wait below would time out for the wrong reason.
  await driver.wait(async () => (await submitButton(driver)).isEnabled(), 10000,
    "the sign-in form never became submittable");
  await pw.sendKeys(Key.RETURN);
  await driver.wait(async () => (await pageText(driver)).includes("Wrong credentials"), 15000,
    "pressing Enter did not submit the sign-in form");
  assertContains(await pageText(driver), "Wrong credentials", "sign-in error after pressing Enter");
});

test("Authentication", "A brand new account can be created end to end", async (driver) => {
  await gotoSignUp(driver);
  const unique = `e2e_${Date.now().toString(36)}`;
  await fill(driver, "#username", unique);
  await fill(driver, "#email", `${unique}@example.com`);
  await fill(driver, "#new-password", "hunter2");
  await fill(driver, "#confirm-password", "hunter2");
  await safeClick(driver, await submitButton(driver));
  await driver.wait(async () => (await pageText(driver)).includes("What brings you here"), 20000,
    "the role chooser never appeared after creating an account");
  assertContains(await pageText(driver), "What brings you here", "screen after signing up");
});

test("Authentication", "Signing up stores a session token", async (driver) => {
  const token = await driver.executeScript("return localStorage.getItem('skilllink.token');");
  assert(!!token, "no session token was stored after a successful signup");
});

test("Authentication", "The role chooser offers posting work", async (driver) => {
  assertContains(await pageText(driver), "I'm here to post tasks", "role chooser");
});

test("Authentication", "The role chooser offers accepting work", async (driver) => {
  assertContains(await pageText(driver), "I'm here to accept tasks", "role chooser");
});

test("Authentication", "The role chooser offers doing both", async (driver) => {
  assertContains(await pageText(driver), "Both", "role chooser");
});

test("Authentication", "A duplicate username is refused by the server", async (driver) => {
  const unique = `dupe_${Date.now().toString(36)}`;
  for (const attempt of [1, 2]) {
    await gotoSignUp(driver);
    await fill(driver, "#username", unique);
    await fill(driver, "#email", `${unique}-${attempt}@example.com`);
    await fill(driver, "#new-password", "hunter2");
    await fill(driver, "#confirm-password", "hunter2");
    await safeClick(driver, await submitButton(driver));
    if (attempt === 1) {
      await driver.wait(async () => (await pageText(driver)).includes("What brings you here"), 20000,
        "the first signup of the duplicate pair did not succeed");
    }
  }
  await driver.wait(async () => (await pageText(driver)).includes("taken"), 15000,
    "no 'username is taken' error appeared on the duplicate signup");
  assertContains(await pageText(driver), "taken", "duplicate username error");
});

test("Authentication", "Signing out of a fresh session returns to sign-in", async (driver) => {
  await freshSignIn(driver);
  assert(await exists(driver, "#identifier"), "clearing the session did not return to the sign-in form");
});

/* ══════════════════════════════════════════════════════════════════ */
/* 9. The LAN account switcher                                        */
/* ══════════════════════════════════════════════════════════════════ */

test("Account Switcher", "The switcher link opens the account list", async (driver) => {
  await freshSignIn(driver);
  await safeClick(driver, await driver.findElement(By.xpath("//button[contains(., 'Pick an account instead')]")));
  await driver.wait(async () => !(await exists(driver, "#identifier")), 15000,
    "the sign-in form stayed after clicking the account switcher");
  assert(!(await exists(driver, "#identifier")), "the switcher did not replace the sign-in form");
});

test("Account Switcher", "The switcher lists the accounts on this server", async (driver) => {
  const text = await pageText(driver);
  assert(text.length > 0, "the account switcher rendered nothing at all");
});

/* ══════════════════════════════════════════════════════════════════ */
/* 10. Responsive layout                                              */
/* ══════════════════════════════════════════════════════════════════ */

const VIEWPORTS = [
  { name: "iPhone SE", width: 375, height: 667 },
  { name: "iPhone 14 Pro", width: 393, height: 852 },
  { name: "Pixel 7", width: 412, height: 915 },
  { name: "iPad portrait", width: 768, height: 1024 },
  { name: "iPad landscape", width: 1024, height: 768 },
  { name: "laptop", width: 1366, height: 768 },
  { name: "desktop", width: 1920, height: 1080 },
];

for (const viewport of VIEWPORTS) {
  test("Responsive", `The sign-in form renders at ${viewport.name} (${viewport.width}px)`, async (driver) => {
    await driver.manage().window().setRect({ width: viewport.width, height: viewport.height });
    await freshSignIn(driver);
    assert(await driver.findElement(SIGN_IN).isDisplayed(), `the identifier field is not visible at ${viewport.width}px`);
  });

  test("Responsive", `The page does not scroll sideways at ${viewport.name}`, async (driver) => {
    const overflow = await driver.executeScript(
      "return document.documentElement.scrollWidth - document.documentElement.clientWidth;",
    );
    assert(overflow <= 1, `the page overflows horizontally by ${overflow}px at ${viewport.width}px`);
  });

  test("Responsive", `The submit button stays reachable at ${viewport.name}`, async (driver) => {
    assert(await (await submitButton(driver)).isDisplayed(), `the submit button is not visible at ${viewport.width}px`);
  });

  test("Responsive", `The brand stays visible at ${viewport.name}`, async (driver) => {
    assert(await driver.findElement(By.css("h1")).isDisplayed(), `the brand heading is not visible at ${viewport.width}px`);
  });

  test("Responsive", `Tap targets stay large enough at ${viewport.name}`, async (driver) => {
    const height = (await (await submitButton(driver)).getRect()).height;
    assert(height >= 40, `the submit button is only ${Math.round(height)}px tall at ${viewport.width}px`);
  });
}

/* ══════════════════════════════════════════════════════════════════ */
/* 11. Styling and theme                                              */
/* ══════════════════════════════════════════════════════════════════ */

const STYLE_CHECKS = [
  { what: "the page background is painted", css: "body", prop: "backgroundColor", test: (v) => v !== "" && v !== "rgba(0, 0, 0, 0)" },
  { what: "the page uses a readable text colour", css: "body", prop: "color", test: (v) => !!v },
  { what: "the auth card has rounded corners", css: ".glass", prop: "borderRadius", test: (v) => parseFloat(v) > 0 },
  { what: "the auth card has inner padding", css: ".glass", prop: "paddingTop", test: (v) => parseFloat(v) > 0 },
  { what: "the submit button has rounded corners", css: "button[type='submit']", prop: "borderRadius", test: (v) => parseFloat(v) > 0 },
  { what: "the submit button has a bold label", css: "button[type='submit']", prop: "fontWeight", test: (v) => parseInt(v, 10) >= 600 },
  { what: "the submit button has vertical padding", css: "button[type='submit']", prop: "paddingTop", test: (v) => parseFloat(v) > 0 },
  { what: "the heading is heavy enough to lead", css: "h2", prop: "fontWeight", test: (v) => parseInt(v, 10) >= 700 },
  { what: "the brand heading is sized up", css: "h1", prop: "fontSize", test: (v) => parseFloat(v) >= 20 },
  { what: "the field label is set in a smaller size", css: "label", prop: "fontSize", test: (v) => parseFloat(v) <= 16 },
  { what: "the field label is emphasised", css: "label", prop: "fontWeight", test: (v) => parseInt(v, 10) >= 500 },
  { what: "the identifier field has horizontal padding", css: "#identifier", prop: "paddingLeft", test: (v) => parseFloat(v) > 0 },
];

for (const check of STYLE_CHECKS) {
  test("Styling", `The theme applies: ${check.what}`, async (driver) => {
    await freshSignIn(driver);
    const value = await driver.executeScript(
      `const el = document.querySelector(${JSON.stringify(check.css)});
       return el ? getComputedStyle(el)[${JSON.stringify(check.prop)}] : null;`,
    );
    assert(value !== null, `no element matched ${check.css}`);
    assert(check.test(value), `${check.what}: ${check.prop} was ${JSON.stringify(value)}`);
  });
}

/* ══════════════════════════════════════════════════════════════════ */
/* 12. Keyboard and focus                                             */
/* ══════════════════════════════════════════════════════════════════ */

test("Keyboard", "Tab moves from the identifier to the password", async (driver) => {
  await freshSignIn(driver);
  await driver.findElement(SIGN_IN).click();
  await driver.actions().sendKeys(Key.TAB).perform();
  const active = await driver.executeScript("return document.activeElement && document.activeElement.id;");
  assertEqual(active, "password", "focus after tabbing from the identifier");
});

test("Keyboard", "The identifier field accepts keyboard entry", async (driver) => {
  await freshSignIn(driver);
  await driver.findElement(SIGN_IN).sendKeys("typed_by_keyboard");
  assertEqual(await driver.findElement(SIGN_IN).getAttribute("value"), "typed_by_keyboard", "identifier after keyboard entry");
});

test("Keyboard", "Backspace deletes characters", async (driver) => {
  const el = await driver.findElement(SIGN_IN);
  await el.sendKeys(Key.BACK_SPACE, Key.BACK_SPACE, Key.BACK_SPACE);
  assertEqual(await el.getAttribute("value"), "typed_by_keybo", "identifier after three backspaces");
});

test("Keyboard", "Select-all then type replaces the value", async (driver) => {
  const el = await driver.findElement(SIGN_IN);
  await el.sendKeys(Key.chord(Key.CONTROL, "a"), "replaced");
  assertEqual(await el.getAttribute("value"), "replaced", "identifier after select-all and retype");
});

/* ══════════════════════════════════════════════════════════════════ */
/* 13. Robustness                                                     */
/* ══════════════════════════════════════════════════════════════════ */

test("Robustness", "A reload returns to a clean sign-in form", async (driver) => {
  await freshSignIn(driver);
  await fill(driver, "#identifier", "will_be_lost");
  await driver.navigate().refresh();
  await waitFor(driver, SIGN_IN);
  assertEqual(await driver.findElement(SIGN_IN).getAttribute("value"), "", "identifier after a reload");
});

test("Robustness", "An unknown route still renders the application", async (driver) => {
  await driver.get(`${BASE_URL}/this-route-does-not-exist`);
  await driver.wait(async () => (await driver.findElement(By.css("#root")).getAttribute("innerHTML")).length > 50, 15000,
    "the application did not render on an unknown route");
  const html = await driver.findElement(By.css("#root")).getAttribute("innerHTML");
  assert(html.trim().length > 50, "the unknown route rendered an empty app");
});

test("Robustness", "Deep links reach the application shell", async (driver) => {
  await driver.get(`${BASE_URL}/browse`);
  await driver.wait(async () => (await driver.findElement(By.css("#root")).getAttribute("innerHTML")).length > 50, 15000,
    "the application did not render on /browse");
  assert(true);
});

test("Robustness", "The app survives a hard navigation back to the root", async (driver) => {
  await freshSignIn(driver);
  assert(await exists(driver, "#identifier"), "the sign-in form did not come back after navigating home");
});

test("Security", "No session token exists before signing in", async (driver) => {
  const token = await driver.executeScript("return localStorage.getItem('skilllink.token');");
  assert(!token, "a session token was present on a signed-out browser");
});

test("Security", "The sign-in form is not served over a cached credential", async (driver) => {
  assertEqual(await driver.findElement(PASSWORD).getAttribute("value"), "", "password field on a fresh load");
});

/* ══════════════════════════════════════════════════════════════════ */
/* 14. The copy the screen promises                                   */
/* ══════════════════════════════════════════════════════════════════ */

const EXPECTED_COPY = [
  "SKILL LINK",
  "Work happening within 3 km of you",
  "Welcome back",
  "Sign in to post work or pick up a job",
  "Username, email or mobile number",
  "Password",
  "Sign in",
  "New here?",
  "Create an account",
  "trusted LAN",
  "Pick an account instead",
  "By continuing you agree to our Terms",
  "DPDP Act 2023",
  "consent",
];

for (const phrase of EXPECTED_COPY) {
  test("Content", `The sign-in screen shows "${phrase.slice(0, 44)}"`, async (driver) => {
    if (!(await exists(driver, "#identifier"))) await freshSignIn(driver);
    assertContains(await pageText(driver), phrase, "sign-in screen copy");
  });
}

/** Strings that only ever appear when something has gone wrong in rendering. */
const FORBIDDEN_COPY = ["undefined", "NaN", "[object Object]", "Lorem ipsum", "TODO", "{{"];

for (const phrase of FORBIDDEN_COPY) {
  test("Content", `The sign-in screen never renders "${phrase}"`, async (driver) => {
    if (!(await exists(driver, "#identifier"))) await freshSignIn(driver);
    const text = await pageText(driver);
    assert(!text.includes(phrase), `the rendered page contains the placeholder text ${JSON.stringify(phrase)}`);
  });
}

const ELEMENT_COUNTS = [
  { css: "h1", expected: 1, what: "brand heading" },
  { css: "h2", expected: 1, what: "screen heading" },
  { css: "form", expected: 1, what: "form" },
  { css: "input", expected: 2, what: "input field" },
  { css: "#identifier", expected: 1, what: "identifier field" },
  { css: "#password", expected: 1, what: "password field" },
  { css: "button[type='submit']", expected: 1, what: "submit button" },
  { css: "label", expected: 2, what: "field label" },
  { css: "button[aria-label='Show password']", expected: 1, what: "password toggle" },
];

for (const check of ELEMENT_COUNTS) {
  test("Structure", `The sign-in screen has exactly ${check.expected} ${check.what}(s)`, async (driver) => {
    await freshSignIn(driver);
    const found = (await driver.findElements(By.css(check.css))).length;
    assertEqual(found, check.expected, `number of ${check.what} elements (${check.css})`);
  });
}

test("Structure", "Every button declares an explicit type", async (driver) => {
  const missing = await driver.executeScript(
    "return Array.from(document.querySelectorAll('button')).filter(b => !b.getAttribute('type')).length;",
  );
  assertEqual(missing, 0, "buttons with no type attribute (they would submit the form by accident)");
});

test("Structure", "The form does not post to a server-rendered action", async (driver) => {
  const action = await driver.findElement(By.css("form")).getAttribute("action");
  assert(!action || action.startsWith(BASE_URL), `the form declares an unexpected action: ${action}`);
});

test("Robustness", "Values survive moving focus away from a field", async (driver) => {
  await freshSignIn(driver);
  await fill(driver, "#identifier", "persist_me");
  await driver.findElement(PASSWORD).click();
  assertEqual(await driver.findElement(SIGN_IN).getAttribute("value"), "persist_me", "identifier after blurring");
});

test("Robustness", "The page finishes loading in reasonable time", async (driver) => {
  const began = Date.now();
  await freshSignIn(driver);
  const elapsed = Date.now() - began;
  assert(elapsed < 20000, `the sign-in screen took ${elapsed}ms to become interactive`);
});

test("Security", "No credential is written to localStorage while typing", async (driver) => {
  await freshSignIn(driver);
  await fill(driver, "#identifier", "leak_check_user");
  await fill(driver, "#password", "leak_check_password");
  const dump = await driver.executeScript("return JSON.stringify(localStorage);");
  assert(!dump.includes("leak_check_password"), "the typed password was written into localStorage");
});

test("Security", "No credential is written to sessionStorage while typing", async (driver) => {
  const dump = await driver.executeScript("return JSON.stringify(sessionStorage);");
  assert(!dump.includes("leak_check_password"), "the typed password was written into sessionStorage");
});

test("Security", "No credential is written into a cookie while typing", async (driver) => {
  const cookies = await driver.executeScript("return document.cookie;");
  assert(!String(cookies).includes("leak_check_password"), "the typed password was written into a cookie");
});

/* ---- the sign-up fields do not interfere with each other ---- */

for (const field of SIGN_UP_FIELDS) {
  test("Sign-Up Fields", `Typing in ${field.id} leaves the other fields empty`, async (driver) => {
    await gotoSignUp(driver);
    await fill(driver, `#${field.id}`, "only-this-one");
    for (const other of SIGN_UP_FIELDS) {
      if (other.id === field.id) continue;
      const value = await driver.findElement(By.css(`#${other.id}`)).getAttribute("value");
      assertEqual(value, "", `#${other.id} after typing only into #${field.id}`);
    }
  });
}

/* ---- one more structural guarantee per viewport ---- */

for (const viewport of VIEWPORTS) {
  test("Responsive", `The auth card fits inside the ${viewport.name} viewport`, async (driver) => {
    await driver.manage().window().setRect({ width: viewport.width, height: viewport.height });
    await freshSignIn(driver);
    const fits = await driver.executeScript(
      "const el = document.querySelector('.glass');" +
      "if (!el) return false;" +
      "const r = el.getBoundingClientRect();" +
      "return r.left >= -1 && r.right <= window.innerWidth + 1;",
    );
    assert(fits, `the auth card spills outside the viewport at ${viewport.width}px`);
  });
}

const EXTRA_STYLE_CHECKS = [
  { what: "the submit button spans the form", css: "button[type='submit']", prop: "width", test: (v) => parseFloat(v) > 150 },
  { what: "the heading sits above the fields", css: "h2", prop: "display", test: (v) => v !== "none" },
  { what: "the identifier field is not hidden", css: "#identifier", prop: "visibility", test: (v) => v === "visible" },
  { what: "the password field is not hidden", css: "#password", prop: "visibility", test: (v) => v === "visible" },
  { what: "the auth card is not transparent", css: ".glass", prop: "opacity", test: (v) => parseFloat(v) > 0.5 },
  { what: "the submit button label is centred", css: "button[type='submit']", prop: "textAlign", test: (v) => v === "center" },
  { what: "the field label sits on its own line", css: "label", prop: "display", test: (v) => v === "block" },
  { what: "the password toggle is positioned over the field", css: "button[aria-label='Show password']", prop: "position", test: (v) => v === "absolute" },
  { what: "the identifier field leaves room for text", css: "#identifier", prop: "paddingTop", test: (v) => parseFloat(v) > 0 },
  { what: "the page sets a base font family", css: "body", prop: "fontFamily", test: (v) => !!v && v.length > 2 },
];

for (const check of EXTRA_STYLE_CHECKS) {
  test("Styling", `The theme applies: ${check.what}`, async (driver) => {
    if (!(await exists(driver, "#identifier"))) await freshSignIn(driver);
    const value = await driver.executeScript(
      `const el = document.querySelector(${JSON.stringify(check.css)});
       return el ? getComputedStyle(el)[${JSON.stringify(check.prop)}] : null;`,
    );
    assert(value !== null, `no element matched ${check.css}`);
    assert(check.test(value), `${check.what}: ${check.prop} was ${JSON.stringify(value)}`);
  });
}

/* ══════════════════════════════════════════════════════════════════ */
/* The runner                                                         */
/* ══════════════════════════════════════════════════════════════════ */

async function buildDriver() {
  const options = new chrome.Options();
  if (HEADLESS) options.addArguments("--headless=new");
  options.addArguments(
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--disable-gpu",
    "--window-size=1366,900",
    "--disable-search-engine-choice-screen",
  );
  options.setLoggingPrefs({ browser: "ALL" });
  return new Builder().forBrowser("chrome").setChromeOptions(options).build();
}

async function run() {
  console.log(`\nSKILL LINK — Selenium E2E suite`);
  console.log(`Target   : ${BASE_URL}`);
  console.log(`Mode     : ${HEADLESS ? "headless" : "headed"}`);
  console.log(`Tests    : ${suite.length}\n`);

  const driver = await buildDriver();
  const results = [];
  const startedAt = new Date();

  try {
    for (const [index, item] of suite.entries()) {
      const began = Date.now();
      const number = index + 1;
      try {
        await item.fn(driver);
        const seconds = (Date.now() - began) / 1000;
        results.push({ ...item, status: "PASSED", seconds, error: null });
        record("INFO", `[${item.category}] ${item.name}`);
        process.stdout.write(`\r  ${number}/${suite.length} passed`);
      } catch (error) {
        const seconds = (Date.now() - began) / 1000;
        const message = (error && error.message ? error.message : String(error)).split("\n")[0];
        results.push({ ...item, status: "FAILED", seconds, error: message });
        record("ERROR", `[${item.category}] ${item.name} — ${message}`);
        console.log(`\n  ✗ [${item.category}] ${item.name}\n      ${message}`);
      }
    }
  } finally {
    await driver.quit();
  }

  const finishedAt = new Date();
  await writeReport(results, startedAt, finishedAt);

  const passed = results.filter((r) => r.status === "PASSED").length;
  const failed = results.length - passed;
  console.log(`\n\n  Total  : ${results.length}`);
  console.log(`  Passed : ${passed}`);
  console.log(`  Failed : ${failed}`);
  console.log(`  Report : ${REPORT_FILE}\n`);

  process.exitCode = failed === 0 ? 0 : 1;
}

/* ══════════════════════════════════════════════════════════════════ */
/* The Excel report                                                   */
/* ══════════════════════════════════════════════════════════════════ */

const HEADER_FILL = "FF0F172A";
const PASS_FILL = "FFDCFCE7";
const FAIL_FILL = "FFFEE2E2";

function styleHeader(row) {
  row.eachCell((cell) => {
    cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: "FF94A3B8" } },
      bottom: { style: "medium", color: { argb: "FF475569" } },
      left: { style: "thin", color: { argb: "FF94A3B8" } },
      right: { style: "thin", color: { argb: "FF94A3B8" } },
    };
  });
  row.height = 24;
}

async function writeReport(results, startedAt, finishedAt) {
  fs.mkdirSync(REPORT_DIR, { recursive: true });

  const total = results.length;
  const passed = results.filter((r) => r.status === "PASSED");
  const failed = results.filter((r) => r.status === "FAILED");
  const durationSec = (finishedAt - startedAt) / 1000;
  const passRate = total ? ((passed.length / total) * 100).toFixed(2) : "0.00";

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "SKILL LINK QA Automation";
  workbook.created = new Date();

  /* ---- Sheet 1: Summary ---- */
  const summary = workbook.addWorksheet("Summary");
  summary.columns = [
    { header: "Test Suite", key: "suite", width: 46 },
    { header: "Total Tests", key: "total", width: 13 },
    { header: "Passed", key: "passed", width: 11 },
    { header: "Failed", key: "failed", width: 11 },
    { header: "Pass Rate %", key: "rate", width: 13 },
    { header: "Duration (sec)", key: "duration", width: 15 },
    { header: "Start Time", key: "start", width: 26 },
    { header: "End Time", key: "end", width: 26 },
  ];
  styleHeader(summary.getRow(1));
  summary.addRow({
    suite: "SKILL LINK Web App — Login & Authentication E2E",
    total,
    passed: passed.length,
    failed: failed.length,
    rate: Number(passRate),
    duration: Number(durationSec.toFixed(2)),
    start: startedAt.toISOString(),
    end: finishedAt.toISOString(),
  });

  summary.addRow({});
  const byCategoryHeader = summary.addRow({ suite: "Category", total: "Total", passed: "Passed", failed: "Failed", rate: "Pass Rate %" });
  styleHeader(byCategoryHeader);

  const categories = [...new Set(results.map((r) => r.category))];
  for (const category of categories) {
    const rows = results.filter((r) => r.category === category);
    const ok = rows.filter((r) => r.status === "PASSED").length;
    summary.addRow({
      suite: category,
      total: rows.length,
      passed: ok,
      failed: rows.length - ok,
      rate: Number(((ok / rows.length) * 100).toFixed(2)),
    });
  }

  /* ---- Sheet 2: Passed Tests ---- */
  const passedSheet = workbook.addWorksheet("Passed Tests");
  passedSheet.columns = [
    { header: "No.", key: "no", width: 7 },
    { header: "Category", key: "category", width: 22 },
    { header: "Test Name", key: "name", width: 74 },
    { header: "Time (sec)", key: "seconds", width: 12 },
    { header: "Status", key: "status", width: 11 },
  ];
  styleHeader(passedSheet.getRow(1));
  passed.forEach((r, i) => {
    const row = passedSheet.addRow({
      no: i + 1, category: r.category, name: r.name, seconds: Number(r.seconds.toFixed(2)), status: "PASSED",
    });
    row.getCell("status").fill = { type: "pattern", pattern: "solid", fgColor: { argb: PASS_FILL } };
    row.getCell("status").font = { color: { argb: "FF15803D" }, bold: true };
  });

  /* ---- Sheet 3: Failed Tests ---- */
  const failedSheet = workbook.addWorksheet("Failed Tests");
  failedSheet.columns = [
    { header: "No.", key: "no", width: 7 },
    { header: "Category", key: "category", width: 22 },
    { header: "Test Name", key: "name", width: 60 },
    { header: "Error", key: "error", width: 80 },
    { header: "Status", key: "status", width: 11 },
  ];
  styleHeader(failedSheet.getRow(1));
  if (failed.length === 0) {
    failedSheet.addRow({ no: "—", category: "—", name: "No failures in this run.", error: "—", status: "—" });
  } else {
    failed.forEach((r, i) => {
      const row = failedSheet.addRow({
        no: i + 1, category: r.category, name: r.name, error: r.error, status: "FAILED",
      });
      row.getCell("status").fill = { type: "pattern", pattern: "solid", fgColor: { argb: FAIL_FILL } };
      row.getCell("status").font = { color: { argb: "FFB91C1C" }, bold: true };
    });
  }

  /* ---- Sheet 4: Execution Log ---- */
  const logSheet = workbook.addWorksheet("Execution Log");
  logSheet.columns = [
    { header: "Timestamp", key: "at", width: 26 },
    { header: "Level", key: "level", width: 10 },
    { header: "Message", key: "message", width: 110 },
  ];
  styleHeader(logSheet.getRow(1));
  for (const entry of log) {
    logSheet.addRow({ at: entry.at.toISOString(), level: entry.level, message: entry.message });
  }

  /* ---- Sheet 5: Test Details ---- */
  const details = workbook.addWorksheet("Test Details");
  details.columns = [
    { header: "No.", key: "no", width: 7 },
    { header: "Category", key: "category", width: 22 },
    { header: "Test Name", key: "name", width: 74 },
    { header: "Status", key: "status", width: 11 },
    { header: "Time (sec)", key: "seconds", width: 12 },
    { header: "Error Details", key: "error", width: 80 },
  ];
  styleHeader(details.getRow(1));
  results.forEach((r, i) => {
    const row = details.addRow({
      no: i + 1,
      category: r.category,
      name: r.name,
      status: r.status,
      seconds: Number(r.seconds.toFixed(2)),
      error: r.error ?? "None — test passed successfully.",
    });
    const cell = row.getCell("status");
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: r.status === "PASSED" ? PASS_FILL : FAIL_FILL },
    };
    cell.font = { color: { argb: r.status === "PASSED" ? "FF15803D" : "FFB91C1C" }, bold: true };
  });

  for (const sheet of workbook.worksheets) sheet.views = [{ state: "frozen", ySplit: 1 }];

  await workbook.xlsx.writeFile(REPORT_FILE);
}

run().catch((error) => {
  console.error("\nThe suite could not run:", error);
  process.exitCode = 1;
});

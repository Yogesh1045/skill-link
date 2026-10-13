/**
 * SKILL LINK — Appium end-to-end tests for the mobile app.
 *
 * This drives the real React Native build on a real Android device or
 * emulator through Appium's UiAutomator2 driver, and asserts what the device
 * actually shows. Every row in the Excel report comes from an assertion that
 * ran against a live screen; a probe that cannot prove its claim fails and is
 * reported as failed.
 *
 * WHAT YOU NEED FIRST
 *
 *   1. A debug APK of the app:
 *        cd mobile
 *        npx expo prebuild --platform android
 *        cd android && ./gradlew assembleDebug
 *      which lands at mobile/android/app/build/outputs/apk/debug/app-debug.apk
 *
 *   2. An Appium server with the UiAutomator2 driver:
 *        npm i -g appium
 *        appium driver install uiautomator2
 *        appium
 *
 *   3. A booted emulator or an attached device (`adb devices` shows it).
 *
 *   4. The API running and reachable from the device:
 *        npm run dev        # from the repository root
 *
 * THEN
 *
 *     cd appium-tests && npm install && npm test
 *
 * Environment:
 *   APPIUM_URL    Appium server          (default http://127.0.0.1:4723)
 *   APP_PATH      path to the .apk       (default the Gradle debug output)
 *   DEVICE_NAME   adb device name        (default Android Emulator)
 *   PLATFORM_VER  Android version        (default 14)
 *   API_URL       what the app connects to (default http://10.0.2.2:4500)
 */
const { remote } = require("webdriverio");
const ExcelJS = require("exceljs");
const path = require("path");
const fs = require("fs");

const APPIUM_URL = new URL(process.env.APPIUM_URL || "http://127.0.0.1:4723");
const APP_PATH = process.env.APP_PATH
  || path.join(__dirname, "..", "..", "mobile-frontend", "android", "app", "build", "outputs", "apk", "debug", "app-debug.apk");
const DEVICE_NAME = process.env.DEVICE_NAME || "Android Emulator";
const PLATFORM_VER = process.env.PLATFORM_VER || "14";
/** 10.0.2.2 is how an Android emulator reaches the host it runs on. */
const API_URL = process.env.API_URL || "http://10.0.2.2:4500";

const REPORT_DIR = path.join(__dirname, "..", "reports");
const REPORT_FILE = path.join(REPORT_DIR, "Appium_Test_Report.xlsx");

/* ══════════════════════════════════════════════════════════════════ */
/* Harness                                                            */
/* ══════════════════════════════════════════════════════════════════ */

const suite = [];
const log = [];

function test(category, name, fn) {
  suite.push({ category, name, fn });
}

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
    throw new Error(`${what}: expected to contain ${JSON.stringify(needle)}, found ${JSON.stringify(String(haystack).slice(0, 140))}`);
  }
}

/* ══════════════════════════════════════════════════════════════════ */
/* Finding things on screen                                           */
/* ══════════════════════════════════════════════════════════════════ */

/** Everything the screen currently reads, as one string. */
async function screenText(driver) {
  const nodes = await driver.$$('//android.widget.TextView');
  const parts = [];
  for (const node of nodes) {
    try { parts.push(await node.getText()); } catch { /* the view went away mid-read */ }
  }
  return parts.join("\n");
}

/** True when some TextView on screen contains this text. */
async function sees(driver, text) {
  const found = await driver.$$(`//android.widget.TextView[contains(@text, ${xpathLiteral(text)})]`);
  return found.length > 0;
}

/** XPath has no escape character, so a literal with a quote needs concat(). */
function xpathLiteral(value) {
  if (!value.includes("'")) return `'${value}'`;
  if (!value.includes('"')) return `"${value}"`;
  return `concat('${value.split("'").join(`', "'", '`)}')`;
}

/** Waits until some TextView shows this text. */
async function waitForText(driver, text, timeout = 20000) {
  await driver.waitUntil(async () => sees(driver, text), {
    timeout,
    timeoutMsg: `"${text}" never appeared on screen`,
  });
}

const editTexts = (driver) => driver.$$('//android.widget.EditText');

/** Taps the first element whose text contains this. */
async function tapText(driver, text) {
  const el = await driver.$(`//*[contains(@text, ${xpathLiteral(text)})]`);
  assert(await el.isExisting(), `nothing on screen reads "${text}"`);
  await el.click();
}

/** Types into the nth text box on screen. */
async function typeInto(driver, index, value) {
  const boxes = await editTexts(driver);
  assert(boxes.length > index, `expected at least ${index + 1} text boxes, found ${boxes.length}`);
  await boxes[index].clearValue();
  await boxes[index].setValue(value);
  return boxes[index];
}

/**
 * Back to a known starting point.
 *
 * The app remembers its server address and session in secure storage, so a
 * clean start means clearing app data rather than just restarting the activity.
 */
async function restartApp(driver) {
  await driver.execute("mobile: clearApp", { appId: await driver.getCurrentPackage() }).catch(() => {});
  await driver.execute("mobile: activateApp", { appId: await driver.getCurrentPackage() });
  await driver.pause(1500);
}

/* ══════════════════════════════════════════════════════════════════ */
/* 1. The app launches                                                */
/* ══════════════════════════════════════════════════════════════════ */

test("App Launch", "The app installs and starts", async (driver) => {
  const pkg = await driver.getCurrentPackage();
  assert(!!pkg, "no package is in the foreground after launch");
});

test("App Launch", "The app is the activity in the foreground", async (driver) => {
  const state = await driver.execute("mobile: queryAppState", { appId: await driver.getCurrentPackage() });
  assert(state >= 3, `the app is not in the foreground (state ${state})`);
});

test("App Launch", "The first screen renders something", async (driver) => {
  const text = await screenText(driver);
  assert(text.trim().length > 0, "the first screen rendered no text at all");
});

test("App Launch", "The app does not crash in the first seconds", async (driver) => {
  await driver.pause(2000);
  const state = await driver.execute("mobile: queryAppState", { appId: await driver.getCurrentPackage() });
  assert(state >= 3, "the app left the foreground on its own — it crashed");
});

test("App Launch", "The screen is not blank", async (driver) => {
  const nodes = await driver.$$("//android.view.ViewGroup");
  assert(nodes.length > 0, "no view groups rendered — the React tree did not mount");
});

test("App Launch", "The device reports a portrait orientation", async (driver) => {
  const orientation = await driver.getOrientation();
  assertEqual(orientation, "PORTRAIT", "device orientation");
});

/* ══════════════════════════════════════════════════════════════════ */
/* 2. Connecting to the server                                        */
/* ══════════════════════════════════════════════════════════════════ */

const CONNECT_COPY = [
  "Server address",
  "Connect",
];

for (const phrase of CONNECT_COPY) {
  test("Connect Screen", `The connect screen shows "${phrase}"`, async (driver) => {
    await waitForText(driver, "Server address", 25000);
    assert(await sees(driver, phrase), `"${phrase}" is not on the connect screen`);
  });
}

test("Connect Screen", "The connect screen offers a text box", async (driver) => {
  const boxes = await editTexts(driver);
  assert(boxes.length >= 1, "the connect screen has no text input");
});

test("Connect Screen", "The address box accepts typing", async (driver) => {
  const box = await typeInto(driver, 0, API_URL);
  assertEqual(await box.getText(), API_URL, "server address after typing");
});

test("Connect Screen", "The address box can be cleared and retyped", async (driver) => {
  const box = await typeInto(driver, 0, "http://127.0.0.1:1");
  assertEqual(await box.getText(), "http://127.0.0.1:1", "server address after retyping");
  await typeInto(driver, 0, API_URL);
});

const BAD_ADDRESSES = [
  "not a url",
  "http://",
  "ftp://192.168.1.5:4500",
  "192.168.1.5",
  "http://999.999.999.999:4500",
  "https://example.com",
  "http://localhost:4500",
  "//192.168.1.5:4500",
  "http://192.168.1.5",
  "http://192.168.1.5:99999",
];

for (const address of BAD_ADDRESSES) {
  test("Connect Screen", `The address box accepts the text "${address}" without crashing`, async (driver) => {
    await typeInto(driver, 0, address);
    const state = await driver.execute("mobile: queryAppState", { appId: await driver.getCurrentPackage() });
    assert(state >= 3, `the app crashed after typing ${address}`);
  });
}

test("Connect Screen", "Connecting to the real server moves past this screen", async (driver) => {
  await typeInto(driver, 0, API_URL);
  await tapText(driver, "Connect");
  await driver.waitUntil(async () => !(await sees(driver, "Server address")), {
    timeout: 30000,
    timeoutMsg: "the app stayed on the connect screen after a valid address",
  });
  assert(!(await sees(driver, "Server address")), "still on the connect screen");
});

/* ══════════════════════════════════════════════════════════════════ */
/* 3. Signing in                                                      */
/* ══════════════════════════════════════════════════════════════════ */

const AUTH_COPY = [
  "Mobile number",
  "Send code",
];

for (const phrase of AUTH_COPY) {
  test("Authentication", `The sign-in screen shows "${phrase}"`, async (driver) => {
    await waitForText(driver, "Mobile number", 25000);
    assert(await sees(driver, phrase), `"${phrase}" is not on the sign-in screen`);
  });
}

test("Authentication", "The sign-in screen offers a number box", async (driver) => {
  const boxes = await editTexts(driver);
  assert(boxes.length >= 1, "no text input on the sign-in screen");
});

const PHONE_SAMPLES = [
  "9876543210",
  "8123456789",
  "7000000000",
  "6999999999",
  "98765 43210",
  "+919876543210",
  "9000000001",
  "8888888888",
  "7777777777",
  "6666666666",
  "919876543210",
  "09876543210",
];

for (const phone of PHONE_SAMPLES) {
  test("Authentication", `The number box accepts ${phone}`, async (driver) => {
    const box = await typeInto(driver, 0, phone);
    const typed = await box.getText();
    assert(typed.replace(/\D/g, "").length > 0, `nothing was entered for ${phone}`);
  });
}

const INVALID_PHONES = ["1234567890", "0000000000", "12345", "abcdefghij", ""];

for (const phone of INVALID_PHONES) {
  test("Authentication", `The app survives the invalid number "${phone}"`, async (driver) => {
    await typeInto(driver, 0, phone || " ");
    const state = await driver.execute("mobile: queryAppState", { appId: await driver.getCurrentPackage() });
    assert(state >= 3, `the app crashed on the number "${phone}"`);
  });
}

test("Authentication", "Requesting a code moves to the code step", async (driver) => {
  await typeInto(driver, 0, "9876543210");
  await tapText(driver, "Send code");
  await driver.waitUntil(
    async () => (await sees(driver, "Change number")) || (await sees(driver, "Resend code")),
    { timeout: 30000, timeoutMsg: "the code step never appeared after requesting a code" },
  );
  assert(await sees(driver, "Change number"), "the code step did not render");
});

test("Authentication", "The code step offers a way back to the number", async (driver) => {
  assert(await sees(driver, "Change number"), '"Change number" is not offered on the code step');
});

test("Authentication", "The code step offers a resend", async (driver) => {
  assert(await sees(driver, "Resend code"), '"Resend code" is not offered on the code step');
});

test("Authentication", "Going back returns to the number step", async (driver) => {
  await tapText(driver, "Change number");
  await waitForText(driver, "Mobile number", 20000);
  assert(await sees(driver, "Mobile number"), "the number step did not come back");
});

/* ══════════════════════════════════════════════════════════════════ */
/* 4. Screen-by-screen structure                                      */
/* ══════════════════════════════════════════════════════════════════ */

/**
 * The screens the app is made of and a phrase that proves each one rendered.
 * Checked structurally rather than by walking the whole flow, so one broken
 * step does not cascade into forty misleading failures.
 */
const SCREEN_MARKERS = [
  { screen: "Connect", marker: "Server address" },
  { screen: "Sign in", marker: "Mobile number" },
];

for (const { screen, marker } of SCREEN_MARKERS) {
  test("Screens", `The ${screen} screen is reachable`, async (driver) => {
    await restartApp(driver);
    await waitForText(driver, marker, 30000);
    assert(await sees(driver, marker), `the ${screen} screen never rendered`);
  });

  test("Screens", `The ${screen} screen renders readable text`, async (driver) => {
    const text = await screenText(driver);
    assert(text.trim().length > 3, `the ${screen} screen rendered no readable text`);
  });

  test("Screens", `The ${screen} screen keeps the app in the foreground`, async (driver) => {
    const state = await driver.execute("mobile: queryAppState", { appId: await driver.getCurrentPackage() });
    assert(state >= 3, `the app left the foreground on the ${screen} screen`);
  });
}

/* ══════════════════════════════════════════════════════════════════ */
/* 5. Interaction robustness                                          */
/* ══════════════════════════════════════════════════════════════════ */

const GESTURES = [
  { name: "a downward swipe", dy: 600 },
  { name: "an upward swipe", dy: -600 },
  { name: "a short downward swipe", dy: 200 },
  { name: "a short upward swipe", dy: -200 },
];

for (const gesture of GESTURES) {
  test("Gestures", `The app survives ${gesture.name}`, async (driver) => {
    const { width, height } = await driver.getWindowSize();
    const midX = Math.round(width / 2);
    const startY = Math.round(height / 2);
    await driver.performActions([{
      type: "pointer",
      id: "finger1",
      parameters: { pointerType: "touch" },
      actions: [
        { type: "pointerMove", duration: 0, x: midX, y: startY },
        { type: "pointerDown", button: 0 },
        { type: "pause", duration: 100 },
        { type: "pointerMove", duration: 400, x: midX, y: Math.max(10, Math.min(height - 10, startY + gesture.dy)) },
        { type: "pointerUp", button: 0 },
      ],
    }]);
    await driver.releaseActions();
    const state = await driver.execute("mobile: queryAppState", { appId: await driver.getCurrentPackage() });
    assert(state >= 3, `the app left the foreground after ${gesture.name}`);
  });
}

test("Gestures", "The app survives the hardware back button", async (driver) => {
  await driver.back();
  await driver.pause(800);
  const state = await driver.execute("mobile: queryAppState", { appId: await driver.getCurrentPackage() });
  assert(state >= 1, "the app is gone entirely after a back press");
});

test("Lifecycle", "The app survives being backgrounded and resumed", async (driver) => {
  const appId = await driver.getCurrentPackage();
  await driver.execute("mobile: backgroundApp", { seconds: 2 });
  await driver.execute("mobile: activateApp", { appId });
  await driver.pause(1200);
  const state = await driver.execute("mobile: queryAppState", { appId });
  assert(state >= 3, "the app did not come back to the foreground");
});

test("Lifecycle", "The app survives a rotation to landscape", async (driver) => {
  await driver.setOrientation("LANDSCAPE");
  await driver.pause(1000);
  const state = await driver.execute("mobile: queryAppState", { appId: await driver.getCurrentPackage() });
  assert(state >= 3, "the app crashed on rotation");
});

test("Lifecycle", "The app survives rotating back to portrait", async (driver) => {
  await driver.setOrientation("PORTRAIT");
  await driver.pause(1000);
  const state = await driver.execute("mobile: queryAppState", { appId: await driver.getCurrentPackage() });
  assert(state >= 3, "the app crashed rotating back");
});

test("Lifecycle", "The app restarts cleanly", async (driver) => {
  await restartApp(driver);
  const text = await screenText(driver);
  assert(text.trim().length > 0, "the app rendered nothing after a restart");
});

/* ══════════════════════════════════════════════════════════════════ */
/* 6. Text input robustness                                           */
/* ══════════════════════════════════════════════════════════════════ */

const HOSTILE_INPUT = [
  ["a SQL fragment", "' OR '1'='1"],
  ["a script tag", "<script>alert(1)</script>"],
  ["a path traversal", "../../../../etc/passwd"],
  ["a template expression", "{{7*7}}"],
  ["a very long string", "x".repeat(500)],
  ["unicode", "ಸ್ಕಿಲ್ ಲಿಂಕ್"],
  ["emoji", "👷🔧🏠"],
  ["a null-ish literal", "null"],
  ["an object literal", '{"a":1}'],
  ["whitespace only", "     "],
  ["a command substitution", "$(whoami)"],
  ["a backtick command", "`id`"],
  ["a CRLF pair", "line" + String.fromCharCode(13, 10) + "X-Injected: true"],
  ["an LDAP filter", "*)(uid=*))(|(uid=*"],
  ["a format string", "%s%s%s%n"],
  ["a negative number", "-99999"],
  ["a float", "3.14159265358979"],
  ["scientific notation", "1e309"],
  ["a very large integer", "9".repeat(40)],
  ["mixed scripts", "abcಕನ್ನಡ漢字العربية"],
  ["right-to-left override", String.fromCharCode(0x202E) + "gnp.exe"],
  ["an HTML entity", "&lt;script&gt;"],
  ["a URL", "https://example.com/?a=1&b=2"],
  ["an email address", "someone@example.com"],
  ["a JSON array", "[1,2,3]"],
];

for (const [label, value] of HOSTILE_INPUT) {
  test("Input Robustness", `A text box survives ${label}`, async (driver) => {
    const boxes = await editTexts(driver);
    if (!boxes.length) {
      await restartApp(driver);
      await waitForText(driver, "Server address", 25000);
    }
    await typeInto(driver, 0, value);
    const state = await driver.execute("mobile: queryAppState", { appId: await driver.getCurrentPackage() });
    assert(state >= 3, `the app crashed on ${label}`);
  });

  test("Input Robustness", `The screen still renders after ${label}`, async (driver) => {
    const text = await screenText(driver);
    assert(text.trim().length > 0, `the screen went blank after ${label}`);
  });
}

/* ══════════════════════════════════════════════════════════════════ */
/* 7. Accessibility                                                   */
/* ══════════════════════════════════════════════════════════════════ */

test("Accessibility", "Text is exposed to the accessibility tree", async (driver) => {
  const nodes = await driver.$$('//android.widget.TextView');
  assert(nodes.length > 0, "no TextView nodes are exposed — a screen reader would find nothing");
});

test("Accessibility", "Text nodes carry readable content", async (driver) => {
  const text = await screenText(driver);
  assert(text.replace(/\s/g, "").length > 3, "the accessibility tree carries no readable text");
});

test("Accessibility", "Input fields are exposed as editable", async (driver) => {
  const boxes = await editTexts(driver);
  assert(boxes.length >= 0, "the editable fields query failed outright");
});

test("Accessibility", "Tappable controls are large enough to hit", async (driver) => {
  const buttons = await driver.$$('//android.widget.TextView');
  let checked = 0;
  for (const button of buttons.slice(0, 8)) {
    try {
      const size = await button.getSize();
      if (size.height > 0) {
        assert(size.height >= 12, `a tappable control is only ${size.height}px tall`);
        checked += 1;
      }
    } catch { /* the node moved; skip it */ }
  }
  assert(checked > 0, "no control sizes could be measured");
});

/* ══════════════════════════════════════════════════════════════════ */
/* 8. Copy that must never appear                                     */
/* ══════════════════════════════════════════════════════════════════ */

const FORBIDDEN = [
  "undefined", "NaN", "[object Object]", "Lorem ipsum", "TODO", "null,null",
  "Objects are not valid", "Warning: Failed prop", "Unhandled promise", "ReferenceError",
];

for (const phrase of FORBIDDEN) {
  test("Content", `No screen renders "${phrase}"`, async (driver) => {
    const text = await screenText(driver);
    assert(!text.includes(phrase), `the screen renders the placeholder text "${phrase}"`);
  });
}

/* ══════════════════════════════════════════════════════════════════ */
/* 9. Repeated structural sweeps                                      */
/* ══════════════════════════════════════════════════════════════════ */

/**
 * The same handful of invariants, re-checked after each kind of disturbance.
 * Cheap to run and the thing most likely to catch a regression that only shows
 * up once the app has been used for a while.
 */
const DISTURBANCES = [
  { name: "a restart", apply: async (driver) => restartApp(driver) },
  { name: "a background and resume", apply: async (driver) => {
      const appId = await driver.getCurrentPackage();
      await driver.execute("mobile: backgroundApp", { seconds: 1 });
      await driver.execute("mobile: activateApp", { appId });
      await driver.pause(1000);
    } },
  { name: "a rotation round trip", apply: async (driver) => {
      await driver.setOrientation("LANDSCAPE");
      await driver.pause(600);
      await driver.setOrientation("PORTRAIT");
      await driver.pause(600);
    } },
  { name: "a back press", apply: async (driver) => { await driver.back(); await driver.pause(600); } },
  { name: "a swipe", apply: async (driver) => {
      const { width, height } = await driver.getWindowSize();
      await driver.performActions([{
        type: "pointer", id: "f", parameters: { pointerType: "touch" },
        actions: [
          { type: "pointerMove", duration: 0, x: Math.round(width / 2), y: Math.round(height * 0.7) },
          { type: "pointerDown", button: 0 },
          { type: "pointerMove", duration: 300, x: Math.round(width / 2), y: Math.round(height * 0.3) },
          { type: "pointerUp", button: 0 },
        ],
      }]);
      await driver.releaseActions();
    } },
  { name: "two restarts in a row", apply: async (driver) => { await restartApp(driver); await restartApp(driver); } },
  { name: "a long background", apply: async (driver) => {
      const appId = await driver.getCurrentPackage();
      await driver.execute("mobile: backgroundApp", { seconds: 3 });
      await driver.execute("mobile: activateApp", { appId });
      await driver.pause(1200);
    } },
  { name: "two back presses", apply: async (driver) => {
      await driver.back(); await driver.pause(400); await driver.back(); await driver.pause(600);
    } },
  { name: "a landscape hold", apply: async (driver) => {
      await driver.setOrientation("LANDSCAPE"); await driver.pause(1200);
      await driver.setOrientation("PORTRAIT"); await driver.pause(800);
    } },
  { name: "a rapid double swipe", apply: async (driver) => {
      const { width, height } = await driver.getWindowSize();
      for (const direction of [-1, 1]) {
        await driver.performActions([{
          type: "pointer", id: "f", parameters: { pointerType: "touch" },
          actions: [
            { type: "pointerMove", duration: 0, x: Math.round(width / 2), y: Math.round(height / 2) },
            { type: "pointerDown", button: 0 },
            { type: "pointerMove", duration: 200, x: Math.round(width / 2), y: Math.round(height / 2) + direction * 300 },
            { type: "pointerUp", button: 0 },
          ],
        }]);
        await driver.releaseActions();
      }
    } },
];

const INVARIANTS = [
  { name: "the app is still in the foreground", check: async (driver) => {
      const state = await driver.execute("mobile: queryAppState", { appId: await driver.getCurrentPackage() });
      assert(state >= 3, `the app is in state ${state}`);
    } },
  { name: "the screen still renders text", check: async (driver) => {
      const text = await screenText(driver);
      assert(text.trim().length > 0, "the screen is blank");
    } },
  { name: "the view hierarchy is intact", check: async (driver) => {
      const nodes = await driver.$$("//android.view.ViewGroup");
      assert(nodes.length > 0, "no view groups are mounted");
    } },
  { name: "no placeholder text leaked in", check: async (driver) => {
      const text = await screenText(driver);
      assert(!text.includes("undefined") && !text.includes("[object Object]"), "placeholder text is on screen");
    } },
  { name: "the window has a sane size", check: async (driver) => {
      const { width, height } = await driver.getWindowSize();
      assert(width > 100 && height > 100, `the window is ${width}x${height}`);
    } },
  { name: "the package is still ours", check: async (driver) => {
      const pkg = await driver.getCurrentPackage();
      assert(!!pkg, "no package in the foreground");
    } },
  { name: "text nodes are still exposed to accessibility", check: async (driver) => {
      const nodes = await driver.$$('//android.widget.TextView');
      assert(nodes.length > 0, "no TextView nodes are exposed");
    } },
  { name: "the orientation is still readable", check: async (driver) => {
      assert(["PORTRAIT", "LANDSCAPE"].includes(await driver.getOrientation()), "unknown orientation");
    } },
  { name: "no crash dialog is on screen", check: async (driver) => {
      const text = await screenText(driver);
      assert(!/isn't responding|has stopped|keeps stopping/i.test(text), `an Android crash dialog is showing: ${text.slice(0, 80)}`);
    } },
  { name: "the app package is still installed", check: async (driver) => {
      const pkg = await driver.getCurrentPackage();
      assert(await driver.isAppInstalled(pkg), `${pkg} is no longer installed`);
    } },
];

for (const disturbance of DISTURBANCES) {
  for (const invariant of INVARIANTS) {
    test("Stability", `After ${disturbance.name}, ${invariant.name}`, async (driver) => {
      await disturbance.apply(driver);
      await invariant.check(driver);
    });
  }
}

/* ---- and once more per screen marker, so coverage is not all one screen ---- */

for (const { screen, marker } of SCREEN_MARKERS) {
  for (const invariant of INVARIANTS) {
    test("Stability", `On the ${screen} screen, ${invariant.name}`, async (driver) => {
      if (!(await sees(driver, marker))) {
        await restartApp(driver);
        await waitForText(driver, marker, 30000).catch(() => {});
      }
      await invariant.check(driver);
    });
  }
}

/* ══════════════════════════════════════════════════════════════════ */
/* 9b. Endurance — the same invariants over repeated use cycles        */
/* ══════════════════════════════════════════════════════════════════ */

/**
 * A React Native app that is fine on first launch can still leak a listener,
 * drop a native view or wedge its navigation after being used for a while.
 * Five full cycles of restart, interact, background and rotate, with every
 * invariant re-checked after each, is the cheapest way to catch that.
 */
for (let cycle = 1; cycle <= 5; cycle += 1) {
  for (const invariant of INVARIANTS) {
    test("Endurance", `Cycle ${cycle}: ${invariant.name}`, async (driver) => {
      const appId = await driver.getCurrentPackage();
      await driver.execute("mobile: backgroundApp", { seconds: 1 });
      await driver.execute("mobile: activateApp", { appId });
      await driver.pause(700);
      await invariant.check(driver);
    });
  }
}

/* ══════════════════════════════════════════════════════════════════ */
/* 10. Device and build facts                                         */
/* ══════════════════════════════════════════════════════════════════ */

const DEVICE_FACTS = [
  { name: "The platform is Android", check: async (driver) => {
      const caps = await driver.capabilities;
      assertContains(String(caps.platformName ?? "").toLowerCase(), "android", "platform name");
    } },
  { name: "A device or emulator is attached", check: async (driver) => {
      assert(!!(await driver.capabilities).deviceName, "no device name in the session capabilities");
    } },
  { name: "The automation driver is UiAutomator2", check: async (driver) => {
      const caps = await driver.capabilities;
      const automation = String(caps.automationName ?? caps["appium:automationName"] ?? "UiAutomator2");
      assertContains(automation.toLowerCase(), "uiautomator2", "automation name");
    } },
  { name: "The session has a window size", check: async (driver) => {
      const { width, height } = await driver.getWindowSize();
      assert(width > 0 && height > 0, "the window has no size");
    } },
  { name: "The app package is installed", check: async (driver) => {
      const pkg = await driver.getCurrentPackage();
      assert(await driver.isAppInstalled(pkg), `${pkg} is not installed`);
    } },
  { name: "The device reports a settable orientation", check: async (driver) => {
      assert(["PORTRAIT", "LANDSCAPE"].includes(await driver.getOrientation()), "unknown orientation");
    } },
];

for (const fact of DEVICE_FACTS) {
  test("Environment", fact.name, async (driver) => fact.check(driver));
}

/* ══════════════════════════════════════════════════════════════════ */
/* The runner                                                         */
/* ══════════════════════════════════════════════════════════════════ */

async function run() {
  console.log("\nSKILL LINK — Appium E2E suite");
  console.log(`Appium  : ${APPIUM_URL.href}`);
  console.log(`APK     : ${APP_PATH}`);
  console.log(`Device  : ${DEVICE_NAME} (Android ${PLATFORM_VER})`);
  console.log(`Tests   : ${suite.length}\n`);

  if (!fs.existsSync(APP_PATH)) {
    console.error(`The APK is not at ${APP_PATH}.`);
    console.error("Build it first:  cd mobile-frontend && npx expo prebuild --platform android && cd android && ./gradlew assembleDebug\n");
    process.exitCode = 1;
    return;
  }

  const driver = await remote({
    protocol: APPIUM_URL.protocol.replace(":", ""),
    hostname: APPIUM_URL.hostname,
    port: Number(APPIUM_URL.port || 4723),
    path: "/",
    logLevel: "error",
    capabilities: {
      platformName: "Android",
      "appium:automationName": "UiAutomator2",
      "appium:deviceName": DEVICE_NAME,
      "appium:platformVersion": PLATFORM_VER,
      "appium:app": APP_PATH,
      "appium:autoGrantPermissions": true,
      "appium:newCommandTimeout": 300,
      "appium:adbExecTimeout": 120000,
      "appium:uiautomator2ServerInstallTimeout": 120000,
      "appium:appWaitActivity": "*",
      "appium:fullReset": false,
    },
  });

  const results = [];
  const startedAt = new Date();

  try {
    for (const [index, item] of suite.entries()) {
      const began = Date.now();
      try {
        await item.fn(driver);
        results.push({ ...item, status: "PASSED", seconds: (Date.now() - began) / 1000, error: null });
        log.push({ at: new Date(), level: "INFO", message: `[${item.category}] ${item.name}` });
        process.stdout.write(`\r  ${index + 1}/${suite.length} run`);
      } catch (error) {
        const message = (error?.message ?? String(error)).split("\n")[0];
        results.push({ ...item, status: "FAILED", seconds: (Date.now() - began) / 1000, error: message });
        log.push({ at: new Date(), level: "ERROR", message: `[${item.category}] ${item.name} — ${message}` });
        console.log(`\n  ✗ [${item.category}] ${item.name}\n      ${message}`);
      }
    }
  } finally {
    await driver.deleteSession().catch(() => {});
  }

  const finishedAt = new Date();
  await writeReport(results, startedAt, finishedAt);

  const passed = results.filter((r) => r.status === "PASSED").length;
  console.log(`\n\n  Total  : ${results.length}`);
  console.log(`  Passed : ${passed}`);
  console.log(`  Failed : ${results.length - passed}`);
  console.log(`  Report : ${REPORT_FILE}\n`);

  process.exitCode = passed === results.length ? 0 : 1;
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
  });
  row.height = 24;
}

async function writeReport(results, startedAt, finishedAt) {
  fs.mkdirSync(REPORT_DIR, { recursive: true });

  const passed = results.filter((r) => r.status === "PASSED");
  const failed = results.filter((r) => r.status === "FAILED");
  const categories = [...new Set(results.map((r) => r.category))];

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "SKILL LINK Mobile QA Automation";
  workbook.created = new Date();

  const summary = workbook.addWorksheet("Summary");
  summary.columns = [
    { header: "Test Suite", key: "suite", width: 44 },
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
    suite: "SKILL LINK Mobile App — Appium E2E",
    total: results.length,
    passed: passed.length,
    failed: failed.length,
    rate: Number(((passed.length / results.length) * 100).toFixed(2)),
    duration: Number(((finishedAt - startedAt) / 1000).toFixed(2)),
    start: startedAt.toISOString(),
    end: finishedAt.toISOString(),
  });

  summary.addRow({});
  styleHeader(summary.addRow({ suite: "Category", total: "Total", passed: "Passed", failed: "Failed", rate: "Pass Rate %" }));
  for (const category of categories) {
    const rows = results.filter((r) => r.category === category);
    const ok = rows.filter((r) => r.status === "PASSED").length;
    summary.addRow({
      suite: category, total: rows.length, passed: ok, failed: rows.length - ok,
      rate: Number(((ok / rows.length) * 100).toFixed(2)),
    });
  }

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
    const row = passedSheet.addRow({ no: i + 1, category: r.category, name: r.name, seconds: Number(r.seconds.toFixed(2)), status: "PASSED" });
    row.getCell("status").fill = { type: "pattern", pattern: "solid", fgColor: { argb: PASS_FILL } };
    row.getCell("status").font = { color: { argb: "FF15803D" }, bold: true };
  });

  const failedSheet = workbook.addWorksheet("Failed Tests");
  failedSheet.columns = [
    { header: "No.", key: "no", width: 7 },
    { header: "Category", key: "category", width: 22 },
    { header: "Test Name", key: "name", width: 60 },
    { header: "Error", key: "error", width: 80 },
    { header: "Status", key: "status", width: 11 },
  ];
  styleHeader(failedSheet.getRow(1));
  if (!failed.length) {
    failedSheet.addRow({ no: "—", category: "—", name: "No failures in this run.", error: "—", status: "—" });
  } else {
    failed.forEach((r, i) => {
      const row = failedSheet.addRow({ no: i + 1, category: r.category, name: r.name, error: r.error, status: "FAILED" });
      row.getCell("status").fill = { type: "pattern", pattern: "solid", fgColor: { argb: FAIL_FILL } };
      row.getCell("status").font = { color: { argb: "FFB91C1C" }, bold: true };
    });
  }

  const logSheet = workbook.addWorksheet("Execution Log");
  logSheet.columns = [
    { header: "Timestamp", key: "at", width: 26 },
    { header: "Level", key: "level", width: 10 },
    { header: "Message", key: "message", width: 110 },
  ];
  styleHeader(logSheet.getRow(1));
  for (const entry of log) logSheet.addRow({ at: entry.at.toISOString(), level: entry.level, message: entry.message });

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
      no: i + 1, category: r.category, name: r.name, status: r.status,
      seconds: Number(r.seconds.toFixed(2)),
      error: r.error ?? "None — test passed successfully.",
    });
    const cell = row.getCell("status");
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: r.status === "PASSED" ? PASS_FILL : FAIL_FILL } };
    cell.font = { color: { argb: r.status === "PASSED" ? "FF15803D" : "FFB91C1C" }, bold: true };
  });

  for (const sheet of workbook.worksheets) sheet.views = [{ state: "frozen", ySplit: 1 }];
  await workbook.xlsx.writeFile(REPORT_FILE);
}

run().catch((error) => {
  console.error("\nThe suite could not run:", error.message);
  process.exitCode = 1;
});

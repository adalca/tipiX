/* global Dataset, FrameGrid */
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright-core";

const home = "http://tipix.test/";
let browser;
let page;
let errors;
let png;

before(async () => {
    const executablePath = process.env.CHROME_PATH || "/usr/bin/google-chrome";
    browser = await chromium.launch({ executablePath, chromiumSandbox: true });
});

after(async () => browser?.close());

beforeEach(async () => {
    page = await browser.newPage();
    page.setDefaultTimeout(5000);
    errors = [];
    page.on("pageerror", error => errors.push(error.message));

    // Serve project files in memory through Playwright. Never contact the example hosts.
    await page.context().route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.protocol === "file:") {
            return route.continue();
        }
        const path = url.pathname.slice(1) || "index.html";
        const asset = /^(js|ext-js|images|style)\/[\w.-]+$/.test(path);
        if (url.origin + "/" === home && (asset || path === "index.html")) {
            return route.fulfill({ path });
        }
        return route.fulfill({ status: 404, body: "Missing test frame" });
    });

    // Use a known non-square image with opaque pixels for rotation and resize checks.
    const encoded = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = 4;
        canvas.height = 2;
        const context = canvas.getContext("2d");
        context.fillStyle = "rgb(50, 100, 150)";
        context.fillRect(0, 0, 4, 2);
        return canvas.toDataURL().split(",")[1];
    });
    png = Buffer.from(encoded, "base64");
});

afterEach(async () => {
    await page.close();
    assert.deepEqual(errors, []);
});

/** Build a tiny valid NIfTI-1 file in x-fastest order, with signed 16-bit voxels. */
function volume(values, depth = 2) {
    const bytes = Buffer.alloc(352 + 2 * values.length);
    bytes.writeInt32LE(348);
    const dimensions = [3, 2, 2, depth, 1, 1, 1, 1];
    dimensions.forEach((value, i) => bytes.writeInt16LE(value, 40 + i * 2));
    bytes.writeInt16LE(4, 70);
    bytes.writeInt16LE(16, 72);
    for (let i = 0; i < 8; i++) {
        bytes.writeFloatLE(1, 76 + 4 * i);
    }

    bytes.writeFloatLE(352, 108);
    bytes.write("n+1\0", 344);
    values.forEach((value, i) => bytes.writeInt16LE(value, 352 + 2 * i));
    return bytes;
}

/** Select files through the actual input and wait for progress, including failed frames. */
async function choose(files) {
    await page.locator("#files").setInputFiles(files);
    await page.waitForFunction(() => document.getElementById("loadPerc").textContent === "100%");
}

/** Read an interior display pixel, away from any interpolation at the image edges. */
async function pixel() {
    return page.locator("#mainDisplay").evaluate(canvas => {
        const context = canvas.getContext("2d");
        const data = context.getImageData(2, 2, 1, 1);
        return [...data.data];
    });
}

/** Send a pointer event at a normalized position, even when an overlay is open. */
async function move(x, y) {
    await page.locator("#mainDisplay").evaluate((canvas, [x, y]) => {
        const rect = canvas.getBoundingClientRect();
        const clientX = rect.left + x * rect.width;
        const clientY = rect.top + y * rect.height;
        canvas.dispatchEvent(new MouseEvent("mousemove", { clientX, clientY }));
    }, [x, y]);
}

test("direct file opening, numeric ordering, locks, rotation and resize", async () => {
    await page.goto(pathToFileURL("index.html").href);
    const names = [
        "f_4_11.png", "f_3_10.png", "f_3_9.png", "f_4_9.png", "f_3_11.png", "f_4_10.png",
    ];
    await page.keyboard.press("x");
    await choose(names.map(name => ({ name, mimeType: "image/png", buffer: png })));
    await page.keyboard.press("y");
    await move(0, 0);
    assert.equal(await page.textContent("#locky"), "true");
    await page.keyboard.press("Escape");
    await move(0, 0);
    assert.equal(await page.textContent("#file-name"), "f_3_9.png");
    await page.keyboard.press("x");
    await move(1, 1);
    assert.equal(await page.textContent("#file-name"), "f_4_9.png");
    await page.keyboard.press("Escape");
    await move(1, 1);
    assert.equal(await page.textContent("#file-name"), "f_4_11.png");

    await page.keyboard.press("i");
    await page.click("#rotate");
    await page.setViewportSize({ width: 1100, height: 800 });
    await page.waitForFunction(() => document.getElementById("mainDisplay").height === 550);
    const width = await page.getAttribute("#mainDisplay", "width");
    assert.equal(width, "275");
    assert.deepEqual(await pixel(), [50, 100, 150, 255]);
    assert.ok(await page.isDisabled("#play"));
});

test("progress finishes for holes and errors, and a new file resets the viewer", async () => {
    await page.goto(home);
    const file = { name: "img_1.PNG", mimeType: "image/png", buffer: png };
    const bad = { ...file, name: "img_3.PNG", buffer: Buffer.from("bad") };
    await choose([file, bad]);
    assert.match(await page.textContent("#status"), /2 of 3/);
    assert.ok(await page.isDisabled("#swap"));
    await move(0.5, 0.5);
    assert.equal(await page.textContent("#file-name"), "Missing frame");

    await choose([{ ...file, name: "standalone.png" }]);
    assert.equal(await page.textContent("#status"), "");
    assert.equal(await page.textContent("#file-name"), "standalone.png");
    assert.deepEqual(await pixel(), [50, 100, 150, 255]);
    assert.ok(await page.isEnabled("#swap"));
});

test("web templates, literal labels, share links and embed sizing", async () => {
    const label = "<b>A & B</b>";
    await page.route(home + "frame_*.png*", route => route.fulfill({ body: png }));
    const path = "frame_%02d_$.png?a=1&b=2";
    const params = new URLSearchParams({ path, xlabel: label, ylabel: "visits" });
    await page.goto(home + "?" + params + "&nDims=2&xBins=3&yBins=2&iframe=300x200");
    await page.waitForFunction(() => document.getElementById("loadPerc").textContent === "100%");
    await move(1, 1);
    assert.equal(await page.textContent("#file-name"), "frame_02_3.png");
    assert.equal(await page.textContent("#xlabelspan"), label);
    assert.equal(await page.locator("#xlabel b").count(), 0);
    assert.equal(await page.getAttribute("#mainDisplay", "width"), "300");
    assert.equal(await page.getAttribute("#mainDisplay", "height"), "150");
    const shared = new URL(await page.getAttribute("#open-dataset", "href"));
    assert.equal(shared.searchParams.get("path"), path);
    assert.equal(shared.searchParams.get("xlabel"), label);
    assert.equal(shared.searchParams.has("iframe"), false);
    assert.equal(await page.textContent("#status"), "");
});

test("form typing is isolated and replacing a playing dataset stops its timer", async () => {
    await page.goto(home);
    await page.click('[data-tab="userSets"]');
    await page.click('[data-load="web"]');
    const path = page.locator('[name="path"]');
    await path.fill("");
    await path.pressSequentially("pictures/x_%d.png");
    assert.equal(await page.isVisible("#info-container"), false);
    assert.equal(await page.textContent("#lockx"), "false");
    await page.fill('[name="xBins"]', "2");
    await page.route(home + "pictures/*", route => route.fulfill({ body: png }));
    await page.click("#userSet button");
    await page.waitForFunction(() => document.getElementById("loadPerc").textContent === "100%");
    await page.click("#info-clip");
    await page.click("#play");
    await page.locator("#file-name", { hasText: "x_2.png" }).waitFor({ state: "attached" });
    await choose([{ name: "new.png", mimeType: "image/png", buffer: png }]);
    assert.equal(await page.textContent("#play"), "Play");
    assert.equal(await page.textContent("#file-name"), "new.png");
    assert.deepEqual(await pixel(), [50, 100, 150, 255]);
});

test("a late response cannot overwrite a replacement dataset", async () => {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route(home + "slow.png", async route => {
        await gate;
        await route.fulfill({ body: png });
    });
    const request = page.waitForRequest(home + "slow.png");
    await page.goto(home + "?path=slow.png&xBins=1", { waitUntil: "domcontentloaded" });
    await request;
    await choose([{ name: "new.png", mimeType: "image/png", buffer: png }]);
    release();
    await page.waitForLoadState("networkidle");
    assert.equal(await page.textContent("#file-name"), "new.png");
    assert.equal(await page.textContent("#status"), "");
});

test("NIfTI workers handle single, gzipped, missing and inconsistent volumes", async () => {
    await page.goto(home);
    const bytes = volume([-10, -10, -10, 0, 0, 0, 10, 0]);
    const file = { name: "scan.nii.gz", mimeType: "application/gzip", buffer: gzipSync(bytes) };
    await choose([file]);
    assert.equal(await page.textContent("#status"), "");
    assert.equal(await page.getAttribute("#loadingCanvas", "height"), "2");
    assert.deepEqual(await pixel(), [255, 255, 255, 255]);
    await move(0, 1);
    assert.deepEqual(await pixel(), [0, 0, 0, 255]);

    const valid = { name: "v_2.nii", mimeType: "application/octet-stream", buffer: bytes };
    await choose([{ ...valid, name: "v_1.nii", buffer: bytes.subarray(0, 354) }, valid]);
    assert.match(await page.textContent("#status"), /1 of 2/);
    assert.equal(await page.textContent("#file-name"), "v_2.nii");
    const small = volume([0, 1, 2, 3], 1);
    await choose([valid, { ...valid, name: "v_3.nii", buffer: small }]);
    assert.match(await page.textContent("#status"), /same slice count/);
    assert.ok(await page.isDisabled("#swap"));
});

test("all six axis pairs preserve exact RGBA values and invert on a rectangular grid", async () => {
    await page.goto(home);
    const result = await page.evaluate(() => {
        const shape = [2, 3, 4, 5];
        const dataset = new Dataset(3, 2, false, 2);
        const grid = new FrameGrid(dataset);
        for (let i = 0; i < 6; i++) {
            const canvas = document.createElement("canvas");
            canvas.width = 5;
            canvas.height = 4;
            const context = canvas.getContext("2d");
            const frame = context.createImageData(5, 4);
            for (let p = 0; p < 20; p++) {
                frame.data.set([20 * i + p, 77, 123, 255], p * 4);
            }
            context.putImageData(frame, 0, 0);
            grid.set(i, canvas);
        }

        // Compute the expected input coordinate independently for every output pixel.
        for (let a = 0; a < 4; a++) {
            for (let b = a + 1; b < 4; b++) {
                grid.swap(a, b);
                const axes = [grid.rows, grid.columns, grid.height, grid.width];
                if (axes[a] !== shape[b] || axes[b] !== shape[a]) {
                    return "wrong shape";
                }
                for (let i = 0; i < grid.columns * grid.rows; i++) {
                    const frame = grid.frame(i);
                    const row = Math.floor(i / grid.columns);
                    for (let p = 0; p < grid.width * grid.height; p++) {
                        const y = Math.floor(p / grid.width);
                        const pos = [row, i % grid.columns, y, p % grid.width];
                        [pos[a], pos[b]] = [pos[b], pos[a]];
                        const value = pos[0] * 60 + pos[1] * 20 + pos[2] * 5 + pos[3];
                        const rgba = frame.data.slice(4 * p, 4 * p + 4);
                        if (rgba.join() !== [value, 77, 123, 255].join()) {
                            return { a, b, i, p, value, rgba };
                        }
                    }
                }
                grid.swap(b, a);
            }
        }
        return "ok";
    });
    assert.equal(result, "ok");
});

test("invalid templates and duplicate files are rejected before replacing a grid", async () => {
    await page.goto(home + "?xBins=1000000&path=f_$.png");
    assert.match(await page.textContent("#status"), /100,000/);

    const file = { name: "t_1.png", buffer: png, mimeType: "image/png" };
    await choose([file]);
    await page.setInputFiles("#files", [file, { ...file, name: "t_01.png" }]);
    assert.match(await page.textContent("#status"), /same frame coordinates/);
    assert.equal(await page.textContent("#file-name"), "t_1.png");
    assert.deepEqual(await pixel(), [50, 100, 150, 255]);

    const errors = await page.evaluate(() => {
        const invalid = [
            { xBins: 0 }, { xBins: 1.5 }, { nDims: 3 }, { nDims: 2, yBins: 1 },
            { path: "file:///test_$.png" }, { path: "no-number.jpg" },
        ];
        return invalid.map(options => {
            try {
                Dataset.fromWeb({ xBins: 2, path: "f_$.png", ...options });
                return false;
            } catch {
                return true;
            }
        });
    });
    assert.ok(errors.every(Boolean));
});

test("drag and drop releases temporary URLs and supports choosing a file again", async () => {
    await page.goto(home);
    await page.click('nav [data-tab="about"]');
    const bytes = [...png];
    await page.evaluate(bytes => {
        const revoke = URL.revokeObjectURL;
        window.revoked = 0;
        URL.revokeObjectURL = url => {
            window.revoked++;
            revoke(url);
        };

        const dataTransfer = new DataTransfer();
        const file = new File([new Uint8Array(bytes)], "drop.png", { type: "image/png" });
        dataTransfer.items.add(file);
        const event = new DragEvent("drop", { dataTransfer, cancelable: true });
        document.getElementById("drop_zone_main").dispatchEvent(event);
    }, bytes);
    await page.waitForFunction(() => window.revoked === 1);
    assert.equal(await page.textContent("#file-name"), "drop.png");
    assert.equal(await page.isVisible("#about-tab"), false);

    const file = { name: "drop.png", buffer: png, mimeType: "image/png" };
    await choose([file]);
    await choose([file]);
    assert.equal(await page.evaluate(() => window.revoked), 3);
    assert.deepEqual(await pixel(), [50, 100, 150, 255]);
});

test("relative web volumes finish even when the first request fails", async () => {
    const data = volume([0, 0, 0, 0, 0, 0, 255, 5]);
    await page.context().route(home + "volumes/v_2.nii", route => route.fulfill({ body: data }));
    await page.goto(home + "?xBins=2&path=volumes/v_$.nii");
    await page.waitForFunction(() => document.getElementById("loadPerc").textContent === "100%");
    assert.match(await page.textContent("#status"), /1 of 2/);
    assert.equal(await page.textContent("#file-name"), "v_2.nii");
    assert.deepEqual(await pixel(), [255, 255, 255, 255]);
});

test("opening a volume directly uses the same orientation and handles bad swaps", async () => {
    await page.goto(pathToFileURL("index.html").href);
    const data = volume([0, 10, 20, 30, 40, 50, 60, 70]);
    await choose([{ name: "v.nii", buffer: data, mimeType: "application/octet-stream" }]);
    assert.equal(await page.textContent("#status"), "");
    assert.deepEqual(await pixel(), [219, 219, 219, 255]);
    await page.click("#info-clip");
    await page.fill("#swap2", "0");
    await page.click("#swap");
    assert.match(await page.textContent("#status"), /different axes/);
    assert.deepEqual(await pixel(), [219, 219, 219, 255]);
    await page.fill("#swap2", "1");
    await page.click("#swap");
    assert.equal(await page.textContent("#status"), "");
    assert.equal(await page.getAttribute("#loadingCanvas", "width"), "2");
    assert.equal(await page.getAttribute("#loadingCanvas", "height"), "1");
    await move(1, 0);
    assert.deepEqual(await pixel(), [73, 73, 73, 255]);
});

test("cross-origin images can display without granting pixel access", async () => {
    const path = "https://example.test/f_$.jpg";
    await page.route("https://example.test/*", route => route.fulfill({ body: png }));
    await page.goto(home + "?xBins=2&path=" + path);
    await page.waitForFunction(() => document.getElementById("loadPerc").textContent === "100%");
    assert.equal(await page.textContent("#status"), "");
    await page.click("#info-clip");
    await page.click("#swap");
    assert.match(await page.textContent("#status"), /CORS/);
    await move(1, 0);
    assert.equal(await page.textContent("#file-name"), "f_2.jpg");
});

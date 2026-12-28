/** tipiX - TIme PIcture eXplorer
 *
 * Copyright (c) 2013 TIPIX <adalca@mit.edu>
 *
 * tipiX is licensed under the MIT License:
 * http://www.opensource.org/licenses/mit-license.php
 *
 * See LICENSE file for more information
 *
 * Author: Adrian V. Dalca, http://www.mit.edu/~adalca/
 */

/* exported Dataset */
"use strict";

/** A row-major grid of image sources, or one row of NIfTI volumes. */
class Dataset {
    static examples = {
        boston4day: { xBins: 5, yBins: 24, path: "boston4day/average_img_%d_%d.jpg" },
        lupus: { xBins: 5, yBins: 56, path: "lupus/lupus_%d_%d.jpg" },
        emerald: { xBins: 337, path: "emerald/img (%d).jpg" },
    };

    /** Keep holes in a numbered series so a missing frame never shifts the others. */
    constructor(columns, rows, volume, dimensions) {
        const count = rows * columns;
        if (![rows, columns].every(Number.isSafeInteger) || rows < 1 || columns < 1) {
            throw new Error("Use positive integers for the number of rows and columns.");
        }
        if (count > 100_000) {
            throw new Error("The grid exceeds 100,000 files. Check the numbering and bin counts.");
        }
        if (volume && dimensions !== 1) {
            throw new Error("Use one file axis for NIfTI. The second axis shows slices.");
        }

        this.columns = columns;
        this.rows = rows;
        this.volume = volume;
        this.sources = new Array(count).fill(null);
        this.crossOrigin = false;
        this.labels = ["", ""];
        this.link = null;
    }

    /** Identify the file type from the path, ignoring a web URL's query and fragment. */
    static isVolume(name) {
        if (/\.nii(\.gz)?$/i.test(name)) {
            return true;
        }
        if (!/\.(jpe?g|png)$/i.test(name)) {
            throw new Error("Choose JPEG, PNG, .nii or .nii.gz files.");
        }
        return false;
    }

    /** Index selected files by their numeric fields, with the row before the column. */
    static fromFiles(files) {
        if (!files.length) {
            throw new Error("Choose at least one file.");
        }
        const first = files[0].name;
        const volume = Dataset.isVolume(first);
        if (files.length === 1) {
            const dataset = new Dataset(1, 1, volume, 1);
            dataset.sources[0] = files[0];
            return dataset;
        }

        // Compare literal filename parts without treating punctuation as a regular expression.
        const parts = first.split(/\d+/);
        const dimensions = parts.length - 1;
        if (dimensions !== 1 && dimensions !== 2) {
            throw new Error("Use one or two numbers per filename, e.g. frame_1_2.png.");
        }

        const entries = [];
        let minX = Infinity;
        let minY = Infinity;
        let maxX = 0;
        let maxY = 0;
        for (const file of files) {
            const literals = file.name.split(/\d+/);
            const matches = parts.every((part, i) => part === literals[i]);
            if (!matches || literals.length !== parts.length) {
                throw new Error("All files must follow the same numbering pattern.");
            }

            const numbers = file.name.match(/\d+/g).map(Number);
            if (!numbers.every(Number.isSafeInteger)) {
                throw new Error("A filename index is too large.");
            }
            const x = numbers.at(-1);
            const y = dimensions === 2 ? numbers[0] : 0;
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
            entries.push({ x, y, file });
        }

        const columns = maxX - minX + 1;
        const rows = maxY - minY + 1;
        const dataset = new Dataset(columns, rows, volume, dimensions);
        for (const { x, y, file } of entries) {
            const index = (y - minY) * columns + (x - minX);
            if (dataset.sources[index]) {
                throw new Error("Two files have the same frame coordinates.");
            }
            dataset.sources[index] = file;
        }
        return dataset;
    }

    /** Expand a one-based web template from the load form, an example or a shared URL. */
    static fromWeb(options) {
        const dimensions = Number(options.nDims || 1);
        const columns = Number(options.xBins);
        const rows = dimensions === 2 ? Number(options.yBins) : 1;
        const path = options.path?.trim();
        if (!path || ![1, 2].includes(dimensions)) {
            throw new Error("Provide a filename and choose one or two dimensions.");
        }

        const url = new URL(path, location.href);
        if (!["http:", "https:"].includes(url.protocol)) {
            throw new Error("Use an HTTP or HTTPS URL for web files.");
        }
        const volume = Dataset.isVolume(url.pathname);
        const dataset = new Dataset(columns, rows, volume, dimensions);
        const slots = /\$|%d|%0(\d+)d/g;
        const placeholders = Array.from(path.matchAll(slots));
        const single = dataset.sources.length === 1 && placeholders.length === 0;
        if (!single && placeholders.length !== dimensions) {
            throw new Error("Use one %d or $ placeholder per file axis, row first.");
        }
        if (placeholders.some(match => Number(match[1]) > 20)) {
            throw new Error("Use at most 20 digits of zero padding.");
        }

        // Keep URL escaping intact and apply zero padding separately to each coordinate.
        for (let index = 0; index < dataset.sources.length; index++) {
            const row = Math.floor(index / columns) + 1;
            const column = index % columns + 1;
            const values = dimensions === 2 ? [row, column] : [column];
            let field = 0;
            dataset.sources[index] = path.replace(slots, (_, width) => {
                const value = String(values[field++]);
                return value.padStart(Number(width) || 0, "0");
            });
        }

        dataset.crossOrigin = Boolean(options.crossOrigin) && options.crossOrigin !== "false";
        dataset.labels = [options.xlabel || "", options.ylabel || ""];
        const link = new URL(location.href);
        link.search = "";
        link.hash = "";
        link.searchParams.set("path", path);
        link.searchParams.set("xBins", columns);
        if (dimensions === 2) {
            link.searchParams.set("nDims", 2);
            link.searchParams.set("yBins", rows);
        }
        for (const key of ["xlabel", "ylabel", "crossOrigin"]) {
            if (options[key]) {
                link.searchParams.set(key, options[key]);
            }
        }
        dataset.link = link.href;
        return dataset;
    }

    /** Use the published image paths without requiring CORS for ordinary display. */
    static example(name) {
        const example = Dataset.examples[name];
        const path = "https://www.mit.edu/~adalca/tipiX/imageSets/" + example.path;
        const nDims = example.yBins ? 2 : 1;
        return Dataset.fromWeb({ ...example, path, nDims });
    }
}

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

/* global Dataset, Viewer */
"use strict";

/** Connect the menus, file pickers and keyboard shortcuts to the viewer. */
class ViewerMenu {
    menu = document.getElementById("menu-container");
    info = document.getElementById("info-container");
    clip = document.getElementById("info-clip");
    form = document.getElementById("userSet");
    tab = null;

    /** Read optional embed settings without treating every query as a dataset. */
    constructor() {
        // Preserve raw printf padding in old links as well as URL-encoded templates.
        const query = location.search.replace(/%0(\d+)d/g, "%250$1d");
        const params = new URLSearchParams(query);
        const size = /^(\d+)x(\d+)$/.exec(params.get("iframe"));
        const width = Number(size?.[1]);
        const height = Number(size?.[2]);
        const valid = width > 0 && height > 0 && width <= 8192 && height <= 8192;
        const iframe = valid ? { width, height } : null;

        this.viewer = new Viewer(iframe);
        this.bindMenus();
        this.bindFiles();
        document.addEventListener("keyup", event => this.shortcut(event));
        document.getElementById("nav-container").hidden = Boolean(iframe);
        document.getElementById("iframe-controls-container").hidden = !iframe;
        if (params.get("quiet")) {
            this.clip.hidden = true;
            document.getElementById("iFrameLogoText").src = "images/logoText_10.png";
        } else if (params.get("debug")) {
            this.toggleInfo();
        }

        const play = params.get("play");
        const delay = Number(play);
        if (Number.isSafeInteger(delay) && delay > 0 && delay <= 2_147_483_647) {
            this.viewer.delay = delay;
        }
        if (params.has("path")) {
            const autoplay = play === "true" || delay > 0;
            this.open(() => Dataset.fromWeb(Object.fromEntries(params)), autoplay);
        }
    }

    /** Report invalid input without discarding an already usable grid. */
    async open(makeDataset, autoplay = false) {
        try {
            const dataset = makeDataset();
            this.showTab(null);
            await this.viewer.load(dataset, autoplay);
        } catch (error) {
            this.viewer.status.textContent = error.message;
        }
    }

    /** Open one panel at a time, loading remote thumbnails only on demand. */
    showTab(name) {
        this.tab = name === this.tab ? null : name;
        this.menu.hidden = !this.tab;
        for (const panel of this.menu.querySelectorAll(".tab")) {
            panel.hidden = panel.id !== this.tab + "-tab";
        }
        for (const button of document.querySelectorAll("#nav-container [data-tab]")) {
            button.setAttribute("aria-expanded", button.dataset.tab === this.tab);
        }

        if (this.tab === "examples") {
            for (const img of this.menu.querySelectorAll("img[data-src]")) {
                img.src = img.dataset.src;
                delete img.dataset.src;
            }
        }
    }

    /** Keep the information panel and its toggle in the same state. */
    toggleInfo() {
        if (!this.clip.hidden) {
            this.info.hidden = !this.info.hidden;
            this.clip.setAttribute("aria-expanded", !this.info.hidden);
        }
    }

    /** Bind navigation buttons, example choices and web loading. */
    bindMenus() {
        for (const button of document.querySelectorAll("[data-tab]")) {
            button.addEventListener("click", () => this.showTab(button.dataset.tab));
        }
        for (const button of document.querySelectorAll("[data-example]")) {
            button.addEventListener("click", () => {
                this.open(() => Dataset.example(button.dataset.example));
            });
        }
        this.clip.addEventListener("click", () => this.toggleInfo());

        const choices = document.querySelectorAll("[data-load]");
        for (const button of choices) {
            button.addEventListener("click", () => {
                for (const choice of choices) {
                    const active = choice === button;
                    choice.setAttribute("aria-expanded", active);
                    document.getElementById("load-" + choice.dataset.load).hidden = !active;
                }
            });
        }
        const base = "https://www.mit.edu/~adalca/tipiX/imageSets/";
        this.form.elements.path.value = base + "bostonStorm/l_average_img_%d.jpg";
        this.form.addEventListener("change", () => {
            const oneAxis = this.form.elements.nDims.value !== "2";
            document.getElementById("yBins").hidden = oneAxis;
            this.form.elements.yBins.disabled = oneAxis;
        });
        this.form.addEventListener("submit", event => {
            event.preventDefault();
            const options = Object.fromEntries(new FormData(this.form));
            this.open(() => Dataset.fromWeb(options));
        });
    }

    /** Share one picker between quick load and the Load panel. Allow repeat selections. */
    bindFiles() {
        const input = document.getElementById("files");
        input.addEventListener("change", () => {
            if (input.files.length) {
                this.open(() => Dataset.fromFiles(input.files));
                input.value = "";
            }
        });

        for (const zone of document.querySelectorAll(".drop-zone")) {
            zone.addEventListener("click", () => input.click());
            zone.addEventListener("dragover", event => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "copy";
            });
            zone.addEventListener("drop", event => {
                event.preventDefault();
                this.open(() => Dataset.fromFiles(event.dataTransfer.files));
            });
        }
    }

    /** Leave typing and browser shortcuts alone while editing a URL or axis number. */
    shortcut(event) {
        const editing = event.target.matches("input, textarea, select, [contenteditable]");
        if (editing || event.ctrlKey || event.altKey || event.metaKey) {
            return;
        }

        const viewer = this.viewer;
        switch (event.key.toLowerCase()) {
            case "x":
                viewer.setLocks(!viewer.lockX, viewer.lockY);
                break;
            case "y":
                viewer.setLocks(viewer.lockX, !viewer.lockY);
                break;
            case "escape":
                viewer.setLocks(false, false);
                break;
            case "c":
                this.showTab("about");
                break;
            case "i":
                this.toggleInfo();
                break;
        }
    }
}

new ViewerMenu();

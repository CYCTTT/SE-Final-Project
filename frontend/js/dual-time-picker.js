(function initDualTimePickers() {
    function pad(n) { return String(n).padStart(2, "0"); }

    function buildHours() {
        const opts = ['<option value="">時</option>'];
        for (let h = 0; h < 24; h++) {
            opts.push(`<option value="${pad(h)}">${pad(h)} 時</option>`);
        }
        return opts.join("");
    }

    function buildMinutes(step = 10) {
        const opts = ['<option value="">分</option>'];
        for (let m = 0; m < 60; m += step) {
            opts.push(`<option value="${pad(m)}">${pad(m)} 分</option>`);
        }
        return opts.join("");
    }

    function normalizeTimeText(val) {
        const cleaned = (val || "").trim().replace("：", ":");
        const m = cleaned.match(/^(\d{1,2}):(\d{1,2})$/);
        if (!m) return null;
        const hh = Number(m[1]), mm = Number(m[2]);
        if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
        return `${pad(hh)}:${pad(mm)}`;
    }

    function attachPicker(inputId) {
        const nativeInput = document.getElementById(inputId);
        if (!nativeInput || nativeInput.dataset.dualReady) return;
        nativeInput.dataset.dualReady = "1";

        const wasRequired = nativeInput.required;
        // 避免隱藏的原生欄位觸發瀏覽器靜默阻擋送出
        nativeInput.required = false;

        const label = document.querySelector(`label[for="${inputId}"]`);
        const wrapper = nativeInput.parentElement;

        const header = document.createElement("div");
        header.className = "time-mode-header";
        const toggleBtn = document.createElement("button");
        toggleBtn.type = "button";
        toggleBtn.className = "time-mode-toggle";
        toggleBtn.textContent = "自由輸入分鐘";

        if (label && label.parentElement === wrapper) {
            wrapper.insertBefore(header, label);
            header.append(label, toggleBtn);
        } else {
            wrapper.insertBefore(header, nativeInput);
            header.appendChild(toggleBtn);
        }

        const quickRow = document.createElement("div");
        quickRow.className = "time-quick-row";
        const hourSel = document.createElement("select");
        hourSel.innerHTML = buildHours();
        hourSel.setAttribute("aria-label", "小時");
        const sep = document.createElement("span");
        sep.className = "time-quick-sep";
        sep.textContent = ":";
        const minSel = document.createElement("select");
        minSel.innerHTML = buildMinutes(10);
        minSel.setAttribute("aria-label", "分鐘");
        quickRow.append(hourSel, sep, minSel);

        const exactInput = document.createElement("input");
        exactInput.type = "text";
        exactInput.className = "time-exact-input";
        exactInput.placeholder = "例如 08:13（24小時制）";
        exactInput.inputMode = "numeric";
        exactInput.maxLength = 5;
        exactInput.hidden = true;

        const errorHint = document.createElement("span");
        errorHint.className = "time-error-hint";
        errorHint.hidden = true;

        nativeInput.hidden = true;
        nativeInput.insertAdjacentElement("afterend", errorHint);
        nativeInput.insertAdjacentElement("afterend", exactInput);
        nativeInput.insertAdjacentElement("afterend", quickRow);

        let mode = "quick";
        let lastSynced = "";

        function showError(msg) {
            errorHint.textContent = msg;
            errorHint.hidden = !msg;
        }

        function setNativeValue(hhmm, triggerChange = true) {
            nativeInput.value = hhmm;
            lastSynced = hhmm;
            showError("");
            if (triggerChange) {
                nativeInput.dispatchEvent(new Event("change", { bubbles: true }));
            }
        }

        function ensureMinuteOption(mm) {
            if (!mm) return;
            if (![...minSel.options].some(o => o.value === mm)) {
                const opt = document.createElement("option");
                opt.value = mm;
                opt.textContent = `${mm} 分`;
                minSel.appendChild(opt);
            }
        }

        function syncFromNative() {
            const v = (nativeInput.value || "").slice(0, 5);
            if (v === lastSynced) return;
            lastSynced = v;
            exactInput.value = v;
            showError("");
            if (v && v.includes(":")) {
                const [hh, mm] = v.split(":");
                hourSel.value = hh;
                ensureMinuteOption(mm);
                minSel.value = mm;
            } else {
                hourSel.value = "";
                minSel.value = "";
            }
        }

        hourSel.addEventListener("change", () => {
            if (hourSel.value) {
                if (!minSel.value) minSel.value = "00";
                const val = `${hourSel.value}:${minSel.value}`;
                exactInput.value = val;
                setNativeValue(val, true);
            } else {
                setNativeValue("", true);
            }
        });

        minSel.addEventListener("change", () => {
            if (hourSel.value && minSel.value) {
                const val = `${hourSel.value}:${minSel.value}`;
                exactInput.value = val;
                setNativeValue(val, true);
            }
        });

        exactInput.addEventListener("input", () => {
            const norm = normalizeTimeText(exactInput.value);
            if (norm) {
                const [hh, mm] = norm.split(":");
                hourSel.value = hh;
                ensureMinuteOption(mm);
                minSel.value = mm;
                setNativeValue(norm, true);
            }
        });

        exactInput.addEventListener("blur", () => {
            const raw = exactInput.value.trim();
            if (!raw) {
                setNativeValue("", true);
                return;
            }
            const norm = normalizeTimeText(raw);
            if (norm) {
                exactInput.value = norm;
                const [hh, mm] = norm.split(":");
                hourSel.value = hh;
                ensureMinuteOption(mm);
                minSel.value = mm;
                setNativeValue(norm, true);
            } else {
                exactInput.value = lastSynced;
                showError("時間格式不正確，請輸入 00:00～23:59（已恢復原值）");
            }
        });

        toggleBtn.addEventListener("click", () => {
            showError("");
            if (mode === "quick") {
                mode = "exact";
                quickRow.hidden = true;
                exactInput.hidden = false;
                exactInput.value = nativeInput.value.slice(0, 5);
                toggleBtn.textContent = "切回快速選單";
                toggleBtn.classList.add("is-exact");
                exactInput.focus();
            } else {
                mode = "quick";
                exactInput.hidden = true;
                quickRow.hidden = false;
                toggleBtn.textContent = "自由輸入分鐘";
                toggleBtn.classList.remove("is-exact");
            }
        });

        if (wasRequired && nativeInput.form) {
            nativeInput.form.addEventListener("submit", event => {
                if (!nativeInput.value) {
                    event.preventDefault();
                    showError("請選擇或輸入時間");
                    if (mode === "exact") {
                        exactInput.focus();
                    } else {
                        hourSel.focus();
                    }
                }
            });
        }

        syncFromNative();
        setInterval(syncFromNative, 250);
    }

    (window.__DUAL_TIME_IDS__ || []).forEach(attachPicker);
})();

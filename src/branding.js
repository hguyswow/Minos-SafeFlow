// NW-29: Minos SafeFlow 오프닝(스플래시), 상세가이드, 후원 및 문의 팝오버 제어

(function () {
  "use strict";

  function escapeStr(val) {
    if (val === null || val === undefined) return "";
    return String(val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getSupportInfo() {
    return window.SUPPORT_INFO || {
      email: "",
      paypal: "",
      bank: { name: "", account: "", holder: "" },
      message: ""
    };
  }

  function buildSupportRows(info) {
    const rows = [];
    const paypal = (info.paypal || "").trim();
    if (paypal) {
      rows.push({ label: "PayPal", value: paypal });
    }
    const bank = info.bank || {};
    const account = (bank.account || "").trim();
    if (account) {
      const bankName = (bank.name || "").trim();
      const holder = (bank.holder || "").trim();
      const bankText = [bankName, account, holder].filter(Boolean).join(" ");
      rows.push({
        label: "계좌 안내",
        value: bankText,
        isBank: true,
        bankParts: { name: bankName, account, holder }
      });
    }
    const email = (info.email || "").trim();
    if (email) {
      rows.push({ label: "문의 메일", value: email });
    }
    return rows;
  }

  async function copyWithFeedback(btn, text) {
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch (_) {
      copied = false;
    }

    if (!copied) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch (_) {
        copied = false;
      }
    }

    const origText = btn.dataset.origLabel || btn.textContent;
    btn.dataset.origLabel = origText;
    btn.textContent = copied ? "복사됨" : "직접 선택";
    setTimeout(() => {
      btn.textContent = origText;
    }, 1500);
  }

  function renderSupportBlock(container, info) {
    if (!container) return;
    const rows = buildSupportRows(info);
    const msgHtml = info.message
      ? `<div class="support-message-box">${escapeStr(info.message)}</div>`
      : "";
    const rowsHtml = rows
      .map((r) => {
        let valHtml = escapeStr(r.value);
        if (r.isBank && r.bankParts) {
          const parts = [];
          if (r.bankParts.name) parts.push(`<span class="support-token">${escapeStr(r.bankParts.name)}</span>`);
          parts.push(`<span class="support-account-num">${escapeStr(r.bankParts.account)}</span>`);
          if (r.bankParts.holder) parts.push(`<span class="support-token">${escapeStr(r.bankParts.holder)}</span>`);
          valHtml = parts.join(" ");
        }
        const valCls = r.isBank ? "support-row-val support-row-val-bank" : "support-row-val";
        return `
      <div class="support-row">
        <span class="support-row-label">${escapeStr(r.label)}</span>
        <span class="${valCls}">${valHtml}</span>
        <button type="button" class="btn-copy-support" data-copy-val="${escapeStr(r.value)}">복사</button>
      </div>`;
      })
      .join("");

    container.innerHTML = `${msgHtml}<div class="support-rows">${rowsHtml}</div>`;

    container.querySelectorAll(".btn-copy-support").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        copyWithFeedback(btn, btn.dataset.copyVal || "");
      });
    });
  }

  function shouldBypassSplash() {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.has("nosplash")) return true;
    } catch (_) {}
    try {
      if (window.localStorage && window.localStorage.getItem("nw-nosplash") === "1") {
        return true;
      }
    } catch (_) {}
    return false;
  }

  function initSplashScreen() {
    const splash = document.getElementById("splash-screen");
    if (!splash) return;

    const info = getSupportInfo();
    const emailEl = document.getElementById("splash-contact-email");
    if (emailEl) {
      emailEl.textContent = info.email ? `후원 및 문의 : ${info.email}` : "";
    }

    if (shouldBypassSplash()) {
      splash.style.display = "none";
      return;
    }

    // NW-30: 자동 포커스는 [시작하기] 버튼에만 부여하고, 본 화면 입력창 포커스는 차단
    const startBtn = document.getElementById("btn-splash-start");
    if (startBtn && typeof startBtn.focus === "function") {
      try {
        startBtn.focus();
      } catch (_) {}
    } else if (document.activeElement && typeof document.activeElement.blur === "function") {
      try {
        document.activeElement.blur();
      } catch (_) {}
    }

    let finished = false;
    let hideTimer = null;

    const reducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function blockBackgroundPaste(e) {
      if (finished) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }

    function handleKeyDown(e) {
      if (finished) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Enter" || e.key === " " || e.code === "Space") {
        closeSplash();
      }
    }

    function closeSplash() {
      if (finished) return;
      finished = true;
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("paste", blockBackgroundPaste, true);

      if (reducedMotion) {
        splash.style.display = "none";
        return;
      }

      splash.classList.add("splash-hiding");
      hideTimer = setTimeout(() => {
        splash.style.display = "none";
      }, 360);
    }

    if (startBtn) {
      startBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        closeSplash();
      });
    }
    splash.addEventListener("click", closeSplash);
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("paste", blockBackgroundPaste, true);

    window.nwCloseSplash = closeSplash;
  }

  function initSupportUI() {
    const info = getSupportInfo();
    renderSupportBlock(document.getElementById("support-info-content"), info);
    renderSupportBlock(document.getElementById("support-popover-content"), info);

    const fabBtn = document.getElementById("btn-support-fab");
    const popover = document.getElementById("support-popover");
    const closeBtn = document.getElementById("btn-support-popover-close");
    if (!fabBtn || !popover) return;

    function setPopoverOpen(open) {
      if (open) {
        popover.classList.add("open");
        fabBtn.setAttribute("aria-expanded", "true");
      } else {
        popover.classList.remove("open");
        fabBtn.setAttribute("aria-expanded", "false");
      }
    }

    fabBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = popover.classList.contains("open");
      setPopoverOpen(!isOpen);
    });

    if (closeBtn) {
      closeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        setPopoverOpen(false);
      });
    }

    document.addEventListener("click", (e) => {
      if (!popover.classList.contains("open")) return;
      if (!popover.contains(e.target) && !fabBtn.contains(e.target)) {
        setPopoverOpen(false);
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && popover.classList.contains("open")) {
        setPopoverOpen(false);
        fabBtn.focus();
      }
    });

    // 테스트/디버깅용 재렌더 훅
    window.nwRefreshSupportUI = function (customInfo) {
      const target = customInfo || getSupportInfo();
      renderSupportBlock(document.getElementById("support-info-content"), target);
      renderSupportBlock(document.getElementById("support-popover-content"), target);
    };
  }

  function initGuideModal() {
    const btnOpen = document.getElementById("btn-open-guide");
    const modal = document.getElementById("modal-guide");
    const btnClose = document.getElementById("btn-close-guide-modal");
    const searchInput = document.getElementById("guide-search-input");
    const searchEmpty = document.getElementById("guide-search-empty");
    if (!btnOpen || !modal) return;

    function applyGuideSearch(resetOnEmpty = false) {
      if (!searchInput) return;
      const q = searchInput.value.trim().toLowerCase();
      const items = modal.querySelectorAll("details.guide-item");
      let visibleCount = 0;
      items.forEach((d) => {
        if (!q) {
          d.style.display = "";
          if (resetOnEmpty) d.open = false;
          visibleCount += 1;
        } else {
          const matched = (d.textContent || "").toLowerCase().includes(q);
          d.style.display = matched ? "" : "none";
          if (matched) {
            d.open = true;
            visibleCount += 1;
          }
        }
      });
      if (searchEmpty) {
        searchEmpty.style.display = q && visibleCount === 0 ? "block" : "none";
      }
    }

    if (searchInput) {
      searchInput.addEventListener("input", () => applyGuideSearch(true));
    }

    let closeTimer = null;
    const reducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function openGuideModal() {
      if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
      if (searchInput) {
        searchInput.value = "";
        applyGuideSearch(false);
      }
      const items = modal.querySelectorAll("details.guide-item");
      items.forEach((d, idx) => {
        d.open = idx === 0;
      });
      modal.style.display = "flex";
      document.body.classList.add("guide-modal-scroll-lock");
      if (reducedMotion) {
        modal.classList.add("guide-modal-open");
      } else {
        requestAnimationFrame(() => modal.classList.add("guide-modal-open"));
      }
      if (btnClose && typeof btnClose.focus === "function") {
        btnClose.focus();
      }
    }

    function closeGuideModal() {
      if (modal.style.display === "none") return;
      modal.classList.remove("guide-modal-open");
      document.body.classList.remove("guide-modal-scroll-lock");
      if (reducedMotion) {
        modal.style.display = "none";
      } else {
        if (closeTimer) clearTimeout(closeTimer);
        closeTimer = setTimeout(() => {
          modal.style.display = "none";
          closeTimer = null;
        }, 200);
      }
      if (typeof btnOpen.focus === "function") {
        btnOpen.focus();
      }
    }

    // capture 단계에서 stopImmediatePropagation 으로 app.js initTabs() 탭 전환 차단
    btnOpen.addEventListener(
      "click",
      (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        openGuideModal();
      },
      true
    );

    if (btnClose) {
      btnClose.addEventListener("click", (e) => {
        e.stopPropagation();
        closeGuideModal();
      });
    }

    modal.addEventListener("click", (e) => {
      if (e.target === modal) {
        closeGuideModal();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && modal.style.display !== "none") {
        e.stopPropagation();
        closeGuideModal();
      }
    });
  }

  function initBranding() {
    initSplashScreen();
    initSupportUI();
    initGuideModal();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initBranding);
  } else {
    initBranding();
  }
})();

(() => {
  if (window !== window.top) return;

  let overlayHost = null;
  let tickIntervalId = null;
  let urlWatchIntervalId = null;
  let currentUrl = window.location.href;

  function cleanup() {
    if (tickIntervalId) {
      clearInterval(tickIntervalId);
      tickIntervalId = null;
    }
    if (urlWatchIntervalId) {
      clearInterval(urlWatchIntervalId);
      urlWatchIntervalId = null;
    }
  }

  function safeSendMessage(message, callback) {
    if (!chrome.runtime || !chrome.runtime.id) {
      cleanup();
      return;
    }

    try {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          const errMsg = chrome.runtime.lastError.message || "";
          if (errMsg.includes("Extension context invalidated")) {
            cleanup();
          }
          return;
        }
        if (callback) callback(response);
      });
    } catch (_) {
      cleanup();
    }
  }

  function pauseAllMedia() {
    document.querySelectorAll("video, audio").forEach((media) => {
      try {
        media.pause();
      } catch (_) {}
    });
  }

  function removeOverlay() {
    if (overlayHost) {
      overlayHost.remove();
      overlayHost = null;
    }
  }

  function formatCustomMessage(template, site, snoozeMinutes) {
    const fallback = `Você atingiu o limite em ${site}. Deseja encerrar agora ou estender por mais ${snoozeMinutes} minutos?`;
    if (!template || !template.trim()) return fallback;
    return template
      .replace(/\{site\}/gi, site)
      .replace(/\{minutos\}/gi, String(snoozeMinutes));
  }

  function showOverlay(state) {
    pauseAllMedia();

    const remainingSnoozes = Math.max(0, state.maxSnoozes - state.snoozeCount);
    const canSnooze = remainingSnoozes > 0;
    const snoozeMin = state.snoozeMinutes || 5;

    if (!overlayHost) {
      overlayHost = document.createElement("div");
      overlayHost.id = "foco-extensao-root";
      const shadow = overlayHost.attachShadow({ mode: "closed" });

      shadow.innerHTML = `
        <style>
          .backdrop {
            position: fixed;
            inset: 0;
            background: rgba(10, 12, 16, 0.8);
            backdrop-filter: blur(6px);
            z-index: 2147483647;
            display: flex;
            align-items: center;
            justify-content: center;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          }
          .modal {
            width: 50vw;
            height: 50vh;
            min-width: 360px;
            min-height: 300px;
            background: #181a20;
            color: #f3f4f6;
            border: 1px solid #2e323d;
            border-radius: 16px;
            box-shadow: 0 25px 60px rgba(0, 0, 0, 0.65);
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            text-align: center;
            padding: 32px;
            box-sizing: border-box;
          }
          .badge {
            background: rgba(239, 68, 68, 0.16);
            color: #fca5a5;
            border: 1px solid rgba(239, 68, 68, 0.35);
            font-size: 0.78rem;
            padding: 4px 10px;
            border-radius: 999px;
            margin-bottom: 12px;
            display: none;
          }
          h2 {
            margin: 0 0 12px;
            font-size: 1.55rem;
            color: #ffffff;
          }
          p {
            margin: 0 0 26px;
            font-size: 1rem;
            color: #d1d5db;
            max-width: 460px;
            line-height: 1.5;
            white-space: pre-line;
          }
          .actions {
            display: flex;
            gap: 16px;
            flex-wrap: wrap;
            justify-content: center;
          }
          button {
            padding: 12px 24px;
            font-size: 1rem;
            font-weight: 600;
            border-radius: 10px;
            border: none;
            cursor: pointer;
            transition: transform 0.1s ease, opacity 0.2s ease;
          }
          button:active {
            transform: scale(0.97);
          }
          .btn-leave {
            background: #ef4444;
            color: #ffffff;
          }
          .btn-leave:hover {
            background: #dc2626;
          }
          .btn-snooze {
            background: #2563eb;
            color: #ffffff;
          }
          .btn-snooze:hover:not(:disabled) {
            background: #1d4ed8;
          }
          .btn-snooze:disabled {
            background: #374151;
            color: #9ca3af;
            cursor: not-allowed;
          }
        </style>
        <div class="backdrop">
          <div class="modal">
            <div class="badge" id="reason-badge"></div>
            <h2 id="modal-title"></h2>
            <p id="msg"></p>
            <div class="actions">
              <button class="btn-leave" id="btn-leave">Sair do site</button>
              <button class="btn-snooze" id="btn-snooze"></button>
            </div>
          </div>
        </div>
      `;

      shadow.getElementById("btn-leave").addEventListener("click", () => {
        if (!chrome.runtime || !chrome.runtime.id) {
          window.close();
          return;
        }
        safeSendMessage({ action: "CLOSE_TAB" });
      });

      shadow.getElementById("btn-snooze").addEventListener("click", () => {
        safeSendMessage(
          { action: "SNOOZE", url: window.location.href },
          (res) => {
            if (res && !res.isBlocked) {
              removeOverlay();
            }
          }
        );
      });

      overlayHost._shadow = shadow;
      document.documentElement.appendChild(overlayHost);
    }

    const shadow = overlayHost._shadow;
    const titleEl = shadow.getElementById("modal-title");
    const msgEl = shadow.getElementById("msg");
    const badgeEl = shadow.getElementById("reason-badge");
    const snoozeBtn = shadow.getElementById("btn-snooze");

    titleEl.textContent =
      state.customTitle && state.customTitle.trim()
        ? state.customTitle
        : "Hora de voltar aos estudos";

    if (state.blockReason === "reopens") {
      badgeEl.style.display = "inline-block";
      badgeEl.textContent = `Bloqueado: ${state.recentVisitsCount} acessos em menos de ${state.shortWindowMinutes} min`;
    } else {
      badgeEl.style.display = "none";
    }

    if (canSnooze) {
      msgEl.textContent = formatCustomMessage(
        state.customMessage,
        state.site,
        snoozeMin
      );
      snoozeBtn.disabled = false;
      snoozeBtn.textContent = `Mais ${snoozeMin} min (${remainingSnoozes} restante${remainingSnoozes > 1 ? "s" : ""})`;
    } else {
      msgEl.textContent =
        state.maxSnoozes === 0
          ? `O modo sem extensões está ativo para ${state.site}.`
          : `Você já usou todos os ${state.maxSnoozes} ciclos de ${snoozeMin} minutos em ${state.site}. Não é possível adicionar mais tempo.`;
      snoozeBtn.disabled = true;
      snoozeBtn.textContent = "Limite de ciclos atingido";
    }
  }

  function handleStateResponse(res) {
    if (!res || !res.monitored) {
      removeOverlay();
      return;
    }
    if (res.isBlocked) {
      showOverlay(res);
    } else {
      removeOverlay();
    }
  }

  // Detecta navegações internas de SPA (ex: YouTube -> YouTube Shorts, Instagram -> Reels)
  function checkUrlChange() {
    if (window.location.href !== currentUrl) {
      currentUrl = window.location.href;
      safeSendMessage(
        { action: "PAGE_OPENED", url: currentUrl },
        handleStateResponse
      );
    }
  }

  function startMonitoring() {
    currentUrl = window.location.href;

    safeSendMessage(
      { action: "PAGE_OPENED", url: currentUrl },
      handleStateResponse
    );

    urlWatchIntervalId = setInterval(checkUrlChange, 500);
    window.addEventListener("popstate", checkUrlChange);
    window.addEventListener("yt-navigate-finish", checkUrlChange);

    tickIntervalId = setInterval(() => {
      checkUrlChange();
      if (document.visibilityState === "visible") {
        safeSendMessage(
          { action: "TICK", url: window.location.href },
          handleStateResponse
        );
      }
    }, 1000);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (!chrome.runtime || !chrome.runtime.id) {
      cleanup();
      return;
    }
    if (area === "local" && (changes.settings || changes.siteStats)) {
      safeSendMessage(
        { action: "SYNC_STATE", url: window.location.href },
        handleStateResponse
      );
    }
  });

  if (document.prerendering) {
    document.addEventListener("prerenderingchange", startMonitoring, { once: true });
  } else {
    startMonitoring();
  }

  window.addEventListener("beforeunload", cleanup);
})();
const DEFAULT_SETTINGS = {
  blockedSites: ["youtube.com/shorts", "instagram.com/reels", "tiktok.com"],
  initialMinutes: 10,
  snoozeMinutes: 5,
  shortWindowMinutes: 10,
  maxReopens: 3,
  maxSnoozes: 3,
  cooldownMinutes: 120,
  strictMode: true,
  strictMethod: "countdown",
  scheduleEnabled: false,
  scheduleDays: [1, 2, 3, 4, 5],
  scheduleStart: "08:00",
  scheduleEnd: "18:00",
  customTitle: "Hora de voltar aos estudos",
  customMessage:
    "Você atingiu o limite em {site}. Deseja encerrar agora ou estender por mais {minutos} minutos?"
};

const STRICT_COUNTDOWN_SECONDS = 15;
const STRICT_PHRASE = "Quero interromper meu foco agora";

function parseTimeToMinutes(timeStr, fallbackMinutes) {
  if (typeof timeStr !== "string" || !/^\d{2}:\d{2}$/.test(timeStr)) {
    return fallbackMinutes;
  }
  const [hours, minutes] = timeStr.split(":").map(Number);
  return hours * 60 + minutes;
}

function isWithinSchedule(settings, nowDate = new Date()) {
  if (!settings.scheduleEnabled) return true;

  const days = Array.isArray(settings.scheduleDays) ? settings.scheduleDays : [];
  if (days.length === 0) return false;

  const startMin = parseTimeToMinutes(settings.scheduleStart, 8 * 60);
  const endMin = parseTimeToMinutes(settings.scheduleEnd, 18 * 60);
  const currentMin = nowDate.getHours() * 60 + nowDate.getMinutes();
  const today = nowDate.getDay();

  if (startMin === endMin) {
    return days.includes(today);
  }

  if (startMin < endMin) {
    return days.includes(today) && currentMin >= startMin && currentMin < endMin;
  }

  const yesterday = (today + 6) % 7;
  return (
    (days.includes(today) && currentMin >= startMin) ||
    (days.includes(yesterday) && currentMin < endMin)
  );
}

function startPopup() {
  const siteInput = document.getElementById("site-input");
  const addBtn = document.getElementById("add-btn");
  const errorMsg = document.getElementById("error-msg");
  const savedBadge = document.getElementById("saved-badge");
  const strictBanner = document.getElementById("strict-banner");
  const scheduleBanner = document.getElementById("schedule-banner");
  const scheduleBannerText = document.getElementById("schedule-banner-text");
  const siteList = document.getElementById("site-list");

  const initialMinInput = document.getElementById("initial-min");
  const windowMinInput = document.getElementById("window-min");
  const snoozeMinInput = document.getElementById("snooze-min");

  const scheduleEnabledInput = document.getElementById("schedule-enabled");
  const scheduleConfigBox = document.getElementById("schedule-config");
  const scheduleStartInput = document.getElementById("schedule-start");
  const scheduleEndInput = document.getElementById("schedule-end");
  const dayButtons = Array.from(document.querySelectorAll(".day-btn"));

  const strictModeInput = document.getElementById("strict-mode");
  const strictMethodSelect = document.getElementById("strict-method");
  const maxSnoozesInput = document.getElementById("max-snoozes");
  const maxReopensInput = document.getElementById("max-reopens");
  const cooldownMinInput = document.getElementById("cooldown-min");
  const customTitleInput = document.getElementById("custom-title");
  const customMessageInput = document.getElementById("custom-message");

  const toggleAdvBtn = document.getElementById("toggle-adv-btn");
  const advancedPanel = document.getElementById("advanced-panel");
  const advArrow = document.getElementById("adv-arrow");
  const restoreTitleBtn = document.getElementById("restore-title-btn");
  const restoreMsgBtn = document.getElementById("restore-msg-btn");
  const resetBtn = document.getElementById("reset-btn");

  const frictionModal = document.getElementById("friction-modal");
  const frictionActionLabel = document.getElementById("friction-action-label");
  const frictionCountdownBox = document.getElementById("friction-countdown-box");
  const frictionTimerText = document.getElementById("friction-timer-text");
  const frictionProgressBar = document.getElementById("friction-progress-bar");
  const frictionPhraseBox = document.getElementById("friction-phrase-box");
  const frictionPhraseTarget = document.getElementById("friction-phrase-target");
  const frictionPhraseInput = document.getElementById("friction-phrase-input");
  const frictionCancelBtn = document.getElementById("friction-cancel-btn");
  const frictionConfirmBtn = document.getElementById("friction-confirm-btn");

  if (!addBtn || !siteInput) return;

  let badgeTimeout = null;
  let frictionTimerId = null;
  let pendingFrictionAction = null;

  function showSavedFeedback() {
    if (!savedBadge) return;
    savedBadge.classList.add("visible");
    clearTimeout(badgeTimeout);
    badgeTimeout = setTimeout(() => {
      savedBadge.classList.remove("visible");
    }, 1200);
  }

  function setError(message) {
    errorMsg.textContent = message || "";
    if (message) {
      siteInput.classList.add("invalid");
    } else {
      siteInput.classList.remove("invalid");
    }
  }

  function parseAndValidateLink(raw) {
    const trimmed = raw.trim();
    if (!trimmed) {
      return { valid: false, error: "Digite um domínio ou caminho (ex: youtube.com/shorts)." };
    }

    let parsedUrl;
    try {
      const withProtocol = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed)
        ? trimmed
        : `https://${trimmed}`;
      parsedUrl = new URL(withProtocol);
    } catch {
      return { valid: false, error: "Link inválido. Ex: youtube.com/shorts" };
    }

    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      return { valid: false, error: "Apenas links web (http/https) são permitidos." };
    }

    const domain = parsedUrl.hostname.replace(/^www\./, "").toLowerCase();
    const domainRegex = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

    if (!domainRegex.test(domain)) {
      return { valid: false, error: "Domínio inválido. Verifique o endereço digitado." };
    }

    const cleanPath = parsedUrl.pathname.replace(/\/+$/, "").toLowerCase();
    const rule = cleanPath ? `${domain}${cleanPath}` : domain;

    return { valid: true, rule };
  }

  async function getSettings() {
    const data = await chrome.storage.local.get("settings");
    return { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
  }

  function getAllowedSeconds(stat, settings) {
    if (stat.snoozeCount > 0 && typeof stat.customAllowedSeconds === "number") {
      return stat.customAllowedSeconds;
    }
    return settings.initialMinutes * 60;
  }

  async function hasActiveBlock() {
    const data = await chrome.storage.local.get(["settings", "siteStats"]);
    const settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };

    // Fora da janela de estudo, nenhum site está bloqueado
    if (!isWithinSchedule(settings)) return false;

    const siteStats = data.siteStats || {};
    const now = Date.now();
    const cooldownMs = settings.cooldownMinutes * 60 * 1000;
    const windowMs = settings.shortWindowMinutes * 60 * 1000;

    return settings.blockedSites.some((site) => {
      const stat = siteStats[site];
      if (!stat) return false;
      if (now - stat.lastActivity > cooldownMs) return false;

      const allowedSeconds = getAllowedSeconds(stat, settings);
      const isBlockedByTime =
        stat.blockedByTime && stat.timeSpentSeconds >= allowedSeconds;
      const recentVisits = (stat.recentVisits || []).filter(
        (ts) => now - ts <= windowMs
      );
      const isBlockedByReopens =
        stat.blockedByReopens && recentVisits.length >= settings.maxReopens;

      return isBlockedByTime || isBlockedByReopens;
    });
  }

  function renderScheduleUI(settings) {
    scheduleEnabledInput.checked = Boolean(settings.scheduleEnabled);
    scheduleConfigBox.classList.toggle("disabled", !settings.scheduleEnabled);
    scheduleStartInput.value = settings.scheduleStart || "08:00";
    scheduleEndInput.value = settings.scheduleEnd || "18:00";

    const selectedDays = Array.isArray(settings.scheduleDays)
      ? settings.scheduleDays
      : [];
    dayButtons.forEach((btn) => {
      const dayNum = Number(btn.dataset.day);
      btn.classList.toggle("active", selectedDays.includes(dayNum));
    });
  }

  async function updateStatusBanners() {
    const settings = await getSettings();
    const inSchedule = isWithinSchedule(settings);

    if (settings.scheduleEnabled && !inSchedule) {
      scheduleBannerText.textContent = `Fora do horário (${settings.scheduleStart}–${settings.scheduleEnd}): sites liberados.`;
      scheduleBanner.classList.add("visible");
    } else {
      scheduleBanner.classList.remove("visible");
    }

    const strictActive = settings.strictMode && (await hasActiveBlock());
    strictBanner.classList.toggle("visible", strictActive);
  }

  function closeFrictionModal() {
    if (frictionTimerId) {
      clearInterval(frictionTimerId);
      frictionTimerId = null;
    }
    pendingFrictionAction = null;
    frictionModal.classList.add("hidden");
  }

  async function runWithStrictFriction(actionLabel, onConfirm) {
    const settings = await getSettings();
    const needsFriction = settings.strictMode && (await hasActiveBlock());

    if (!needsFriction) {
      await onConfirm();
      await updateStatusBanners();
      return;
    }

    closeFrictionModal();
    pendingFrictionAction = onConfirm;
    frictionActionLabel.textContent = `Ação solicitada: ${actionLabel}`;
    frictionConfirmBtn.disabled = true;

    if (settings.strictMethod === "phrase") {
      frictionCountdownBox.classList.add("hidden");
      frictionPhraseBox.classList.remove("hidden");
      frictionPhraseTarget.textContent = STRICT_PHRASE;
      frictionPhraseInput.value = "";
      frictionConfirmBtn.textContent = "Confirmar";
      frictionModal.classList.remove("hidden");
      frictionPhraseInput.focus();
    } else {
      frictionPhraseBox.classList.add("hidden");
      frictionCountdownBox.classList.remove("hidden");

      let secondsLeft = STRICT_COUNTDOWN_SECONDS;
      frictionTimerText.textContent = `${secondsLeft}s`;
      frictionProgressBar.style.width = "0%";
      frictionConfirmBtn.textContent = `Aguarde (${secondsLeft}s)`;
      frictionModal.classList.remove("hidden");

      frictionTimerId = setInterval(() => {
        secondsLeft -= 1;
        const pct = Math.min(
          100,
          ((STRICT_COUNTDOWN_SECONDS - secondsLeft) / STRICT_COUNTDOWN_SECONDS) * 100
        );
        frictionProgressBar.style.width = `${pct}%`;

        if (secondsLeft <= 0) {
          clearInterval(frictionTimerId);
          frictionTimerId = null;
          frictionTimerText.textContent = "Liberado";
          frictionConfirmBtn.disabled = false;
          frictionConfirmBtn.textContent = "Confirmar";
        } else {
          frictionTimerText.textContent = `${secondsLeft}s`;
          frictionConfirmBtn.textContent = `Aguarde (${secondsLeft}s)`;
        }
      }, 1000);
    }
  }

  frictionPhraseInput.addEventListener("paste", (e) => e.preventDefault());
  frictionPhraseInput.addEventListener("drop", (e) => e.preventDefault());
  frictionPhraseInput.addEventListener("input", () => {
    const matches =
      frictionPhraseInput.value.trim().toLowerCase() ===
      STRICT_PHRASE.toLowerCase();
    frictionConfirmBtn.disabled = !matches;
  });
  frictionPhraseInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !frictionConfirmBtn.disabled) {
      frictionConfirmBtn.click();
    }
  });

  frictionCancelBtn.addEventListener("click", closeFrictionModal);
  frictionConfirmBtn.addEventListener("click", async () => {
    if (frictionConfirmBtn.disabled || !pendingFrictionAction) return;
    const actionToRun = pendingFrictionAction;
    closeFrictionModal();
    await actionToRun();
    await updateStatusBanners();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !frictionModal.classList.contains("hidden")) {
      closeFrictionModal();
    }
  });

  let saveQueue = Promise.resolve();
  function saveSettings(updater, rerenderList = false) {
    saveQueue = saveQueue
      .then(async () => {
        const settings = await getSettings();
        updater(settings);
        await chrome.storage.local.set({ settings });
        showSavedFeedback();
        renderScheduleUI(settings);
        if (rerenderList) {
          renderSiteList(settings);
        }
        await updateStatusBanners();
      })
      .catch(console.error);
    return saveQueue;
  }

  function renderSiteList(settings) {
    siteList.innerHTML = "";
    settings.blockedSites.forEach((site) => {
      const li = document.createElement("li");
      const span = document.createElement("span");
      span.textContent = site;
      li.appendChild(span);

      const delBtn = document.createElement("button");
      delBtn.textContent = "Remover";
      delBtn.className = "danger";
      delBtn.onclick = () => {
        runWithStrictFriction(`Remover "${site}"`, async () => {
          await saveSettings((s) => {
            s.blockedSites = s.blockedSites.filter((item) => item !== site);
          }, true);
        });
      };

      li.appendChild(delBtn);
      siteList.appendChild(li);
    });
  }

  async function initUI() {
    const settings = await getSettings();
    initialMinInput.value = settings.initialMinutes;
    windowMinInput.value = settings.shortWindowMinutes;
    snoozeMinInput.value = settings.snoozeMinutes;
    strictModeInput.checked = Boolean(settings.strictMode);
    strictMethodSelect.value = settings.strictMethod || "countdown";
    maxSnoozesInput.value = settings.maxSnoozes;
    maxReopensInput.value = settings.maxReopens;
    cooldownMinInput.value = settings.cooldownMinutes;
    customTitleInput.value = settings.customTitle;
    customMessageInput.value = settings.customMessage;
    renderScheduleUI(settings);
    renderSiteList(settings);
    await updateStatusBanners();
  }

  async function handleAddSite() {
    const result = parseAndValidateLink(siteInput.value);
    if (!result.valid) {
      setError(result.error);
      return;
    }

    const settings = await getSettings();
    if (settings.blockedSites.includes(result.rule)) {
      setError(`"${result.rule}" já está na lista.`);
      return;
    }

    setError("");
    await saveSettings((s) => {
      s.blockedSites.push(result.rule);
    }, true);
    siteInput.value = "";
  }

  addBtn.addEventListener("click", handleAddSite);
  siteInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") handleAddSite();
  });
  siteInput.addEventListener("input", () => {
    if (errorMsg.textContent) setError("");
  });

  function bindNumberInput(inputEl, key, minVal, fallbackVal) {
    inputEl.addEventListener("input", () => {
      if (inputEl.value === "") return;
      const parsed = parseInt(inputEl.value, 10);
      const val = Number.isNaN(parsed) ? fallbackVal : Math.max(minVal, parsed);
      saveSettings((s) => {
        s[key] = val;
      });
    });
  }

  bindNumberInput(initialMinInput, "initialMinutes", 0, 10);
  bindNumberInput(windowMinInput, "shortWindowMinutes", 1, 10);
  bindNumberInput(snoozeMinInput, "snoozeMinutes", 1, 5);
  bindNumberInput(maxSnoozesInput, "maxSnoozes", 0, 3);
  bindNumberInput(maxReopensInput, "maxReopens", 2, 3);
  bindNumberInput(cooldownMinInput, "cooldownMinutes", 1, 120);

  // Controles do Horário de Funcionamento (protegidos pelo Modo Estrito se bloqueado)
  scheduleEnabledInput.addEventListener("change", async () => {
    const newValue = scheduleEnabledInput.checked;
    const settings = await getSettings();

    if (settings.strictMode && (await hasActiveBlock())) {
      scheduleEnabledInput.checked = settings.scheduleEnabled;
      runWithStrictFriction("Alterar horário de funcionamento", async () => {
        await saveSettings((s) => {
          s.scheduleEnabled = newValue;
        });
      });
      return;
    }

    saveSettings((s) => {
      s.scheduleEnabled = newValue;
    });
  });

  dayButtons.forEach((btn) => {
    btn.addEventListener("click", async () => {
      const dayNum = Number(btn.dataset.day);
      const settings = await getSettings();

      const applyToggle = async () => {
        await saveSettings((s) => {
          const current = Array.isArray(s.scheduleDays) ? s.scheduleDays : [];
          if (current.includes(dayNum)) {
            s.scheduleDays = current.filter((d) => d !== dayNum);
          } else {
            s.scheduleDays = [...current, dayNum];
          }
        });
      };

      if (settings.strictMode && (await hasActiveBlock())) {
        runWithStrictFriction("Alterar dias de funcionamento", applyToggle);
        return;
      }

      applyToggle();
    });
  });

  function bindTimeInput(inputEl, key) {
    inputEl.addEventListener("change", async () => {
      const newVal = inputEl.value;
      if (!newVal) return;

      const settings = await getSettings();
      if (settings.strictMode && (await hasActiveBlock())) {
        inputEl.value = settings[key];
        runWithStrictFriction("Alterar horário de funcionamento", async () => {
          await saveSettings((s) => {
            s[key] = newVal;
          });
        });
        return;
      }

      saveSettings((s) => {
        s[key] = newVal;
      });
    });
  }

  bindTimeInput(scheduleStartInput, "scheduleStart");
  bindTimeInput(scheduleEndInput, "scheduleEnd");

  strictModeInput.addEventListener("change", async () => {
    const wantsToEnable = strictModeInput.checked;
    if (!wantsToEnable && (await hasActiveBlock())) {
      strictModeInput.checked = true;
      runWithStrictFriction("Desativar Modo Estrito", async () => {
        strictModeInput.checked = false;
        await saveSettings((s) => {
          s.strictMode = false;
        });
      });
      return;
    }

    saveSettings((s) => {
      s.strictMode = wantsToEnable;
    });
  });

  strictMethodSelect.addEventListener("change", () => {
    saveSettings((s) => {
      s.strictMethod = strictMethodSelect.value;
    });
  });

  customTitleInput.addEventListener("input", () => {
    saveSettings((s) => {
      s.customTitle = customTitleInput.value;
    });
  });

  restoreTitleBtn.addEventListener("click", () => {
    customTitleInput.value = DEFAULT_SETTINGS.customTitle;
    saveSettings((s) => {
      s.customTitle = DEFAULT_SETTINGS.customTitle;
    });
  });

  customMessageInput.addEventListener("input", () => {
    saveSettings((s) => {
      s.customMessage = customMessageInput.value;
    });
  });

  restoreMsgBtn.addEventListener("click", () => {
    customMessageInput.value = DEFAULT_SETTINGS.customMessage;
    saveSettings((s) => {
      s.customMessage = DEFAULT_SETTINGS.customMessage;
    });
  });

  toggleAdvBtn.addEventListener("click", () => {
    const isHidden = advancedPanel.classList.toggle("hidden");
    advArrow.textContent = isHidden ? "▾" : "▴";
  });

  resetBtn.addEventListener("click", () => {
    runWithStrictFriction("Resetar todos os contadores", async () => {
      await chrome.storage.local.set({ siteStats: {} });
      resetBtn.textContent = "Contadores zerados!";
      setTimeout(() => {
        resetBtn.textContent = "Resetar contadores agora";
      }, 1500);
    });
  });

  initUI();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", startPopup);
} else {
  startPopup();
}
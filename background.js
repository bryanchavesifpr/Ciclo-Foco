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
  scheduleDays: [1, 2, 3, 4, 5], // 0 = Dom ... 6 = Sáb
  scheduleStart: "08:00",
  scheduleEnd: "18:00",
  customTitle: "Hora de voltar aos estudos",
  customMessage:
    "Você atingiu o limite em {site}. Deseja encerrar agora ou estender por mais {minutos} minutos?"
};

let queue = Promise.resolve();
function runSerialized(fn) {
  queue = queue.then(fn).catch(console.error);
  return queue;
}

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

function getMatchedRule(rawUrl, blockedSites) {
  if (!rawUrl) return null;

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    return null;
  }

  const cleanHost = parsedUrl.hostname.replace(/^www\./, "").toLowerCase();
  const cleanPath = parsedUrl.pathname.replace(/\/+$/, "").toLowerCase();

  const sortedRules = [...blockedSites].sort((a, b) => b.length - a.length);

  return (
    sortedRules.find((rule) => {
      const slashIdx = rule.indexOf("/");
      if (slashIdx === -1) {
        return cleanHost === rule || cleanHost.endsWith("." + rule);
      }

      const ruleDomain = rule.slice(0, slashIdx);
      const rulePath = rule.slice(slashIdx);

      const domainMatches =
        cleanHost === ruleDomain || cleanHost.endsWith("." + ruleDomain);
      const pathMatches =
        cleanPath === rulePath || cleanPath.startsWith(rulePath + "/");

      return domainMatches && pathMatches;
    }) || null
  );
}

async function getData() {
  const data = await chrome.storage.local.get(["settings", "siteStats"]);
  return {
    settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}) },
    siteStats: data.siteStats || {}
  };
}

function createFreshStat(now) {
  return {
    timeSpentSeconds: 0,
    customAllowedSeconds: null,
    snoozeCount: 0,
    blockedByTime: false,
    blockedByReopens: false,
    recentVisits: [],
    lastActivity: now
  };
}

function getAllowedSeconds(stat, settings) {
  if (stat.snoozeCount > 0 && typeof stat.customAllowedSeconds === "number") {
    return stat.customAllowedSeconds;
  }
  return settings.initialMinutes * 60;
}

function setBadge(tabId, text, bgColor, textColor) {
  chrome.action.setBadgeText({ text, tabId });
  if (bgColor) {
    chrome.action.setBadgeBackgroundColor({ color: bgColor, tabId });
  }
  if (textColor && chrome.action.setBadgeTextColor) {
    chrome.action.setBadgeTextColor({ color: textColor, tabId });
  }
}

function updateBadge(tabId, stat, settings, isMonitored = true) {
  if (!tabId) return;

  if (!isMonitored || !stat) {
    setBadge(tabId, "", null, null);
    return;
  }

  const isBlocked = stat.blockedByTime || stat.blockedByReopens;
  if (isBlocked) {
    setBadge(tabId, "BLQ", "#EF4444", "#FFFFFF");
    return;
  }

  const allowedSeconds = getAllowedSeconds(stat, settings);
  const remainingSec = Math.max(0, allowedSeconds - stat.timeSpentSeconds);

  if (remainingSec <= 0) {
    setBadge(tabId, "BLQ", "#EF4444", "#FFFFFF");
  } else if (remainingSec < 60) {
    setBadge(tabId, `${remainingSec}s`, "#F59E0B", "#111827");
  } else {
    const remMin = Math.ceil(remainingSec / 60);
    if (remMin <= 2) {
      setBadge(tabId, `${remMin}m`, "#F59E0B", "#111827");
    } else {
      setBadge(tabId, `${remMin}m`, "#10B981", "#FFFFFF");
    }
  }
}

async function refreshTabBadge(tabId, url) {
  if (!tabId) return;
  const { settings, siteStats } = await getData();

  if (!isWithinSchedule(settings)) {
    updateBadge(tabId, null, settings, false);
    return;
  }

  const matchedRule = getMatchedRule(url || "", settings.blockedSites);
  if (!matchedRule) {
    updateBadge(tabId, null, settings, false);
    return;
  }

  const now = Date.now();
  let stat = { ...createFreshStat(now), ...(siteStats[matchedRule] || {}) };
  if (now - stat.lastActivity > settings.cooldownMinutes * 60 * 1000) {
    stat = createFreshStat(now);
  }

  updateBadge(tabId, stat, settings, true);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "CLOSE_TAB") {
    if (sender.tab && sender.tab.id) {
      chrome.tabs.remove(sender.tab.id);
    }
    return false;
  }

  runSerialized(async () => {
    const { settings, siteStats } = await getData();
    const tabId = sender.tab ? sender.tab.id : null;

    if (!isWithinSchedule(settings)) {
      if (tabId) {
        updateBadge(tabId, null, settings, false);
      }
      sendResponse({ monitored: false, outsideSchedule: true });
      return;
    }

    const matchedRule = getMatchedRule(message.url || "", settings.blockedSites);

    if (!matchedRule) {
      if (tabId) {
        updateBadge(tabId, null, settings, false);
      }
      sendResponse({ monitored: false });
      return;
    }

    const now = Date.now();
    let stat = { ...createFreshStat(now), ...(siteStats[matchedRule] || {}) };

    if (now - stat.lastActivity > settings.cooldownMinutes * 60 * 1000) {
      stat = createFreshStat(now);
    }

    const windowMs = settings.shortWindowMinutes * 60 * 1000;
    const allowedSeconds = getAllowedSeconds(stat, settings);

    if (message.action === "PAGE_OPENED") {
      stat.recentVisits = stat.recentVisits.filter((ts) => now - ts <= windowMs);
      stat.recentVisits.push(now);
      stat.lastActivity = now;

      stat.blockedByReopens = stat.recentVisits.length >= settings.maxReopens;
    }

    if (message.action === "TICK" || message.action === "SYNC_STATE") {
      stat.recentVisits = stat.recentVisits.filter((ts) => now - ts <= windowMs);
      if (stat.recentVisits.length < settings.maxReopens) {
        stat.blockedByReopens = false;
      }

      if (stat.timeSpentSeconds < allowedSeconds) {
        stat.blockedByTime = false;
      } else {
        stat.blockedByTime = true;
      }

      const currentlyBlocked = stat.blockedByTime || stat.blockedByReopens;
      stat.lastActivity = now;

      if (message.action === "TICK" && !currentlyBlocked) {
        stat.timeSpentSeconds += 1;
        if (stat.timeSpentSeconds >= allowedSeconds) {
          stat.blockedByTime = true;
        }
      }
    }

    if (message.action === "SNOOZE") {
      if (stat.snoozeCount < settings.maxSnoozes) {
        stat.snoozeCount += 1;
        stat.customAllowedSeconds =
          stat.timeSpentSeconds + settings.snoozeMinutes * 60;
        stat.blockedByTime = false;
        stat.blockedByReopens = false;
        stat.recentVisits = [now];
        stat.lastActivity = now;
      }
    }

    siteStats[matchedRule] = stat;
    await chrome.storage.local.set({ siteStats });

    const isBlocked = stat.blockedByTime || stat.blockedByReopens;

    if (tabId) {
      updateBadge(tabId, stat, settings, true);
    }

    sendResponse({
      monitored: true,
      site: matchedRule,
      isBlocked,
      blockReason: stat.blockedByReopens ? "reopens" : "time",
      snoozeCount: stat.snoozeCount,
      maxSnoozes: settings.maxSnoozes,
      snoozeMinutes: settings.snoozeMinutes,
      recentVisitsCount: stat.recentVisits.length,
      shortWindowMinutes: settings.shortWindowMinutes,
      customTitle: settings.customTitle,
      customMessage: settings.customMessage
    });
  });

  return true;
});

// Atualiza o badge imediatamente ao trocar de aba
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    await refreshTabBadge(tabId, tab.url);
  } catch (_) {}
});

// Atualiza ou limpa o badge ao navegar para outra URL na mesma aba
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.url) {
    await refreshTabBadge(tabId, changeInfo.url);
  }
});
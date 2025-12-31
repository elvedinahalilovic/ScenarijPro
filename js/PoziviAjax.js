const PoziviAjax = (function () {
  function ajax(method, url, bodyObj, callback) {
    const xhr = new XMLHttpRequest();
    xhr.onreadystatechange = function () {
      if (xhr.readyState === 4) {
        let data = null;
        try { data = xhr.responseText ? JSON.parse(xhr.responseText) : null; }
        catch (e) { data = { message: "Nevalidan JSON u odgovoru." }; }
        callback(xhr.status, data);
      }
    };
    xhr.open(method, url, true);
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.send(bodyObj == null ? null : JSON.stringify(bodyObj));
  }

  return {
    postScenario: (title, cb) =>
      ajax("POST", "/api/scenarios", { title }, cb),

    getScenario: (scenarioId, cb) =>
      ajax("GET", `/api/scenarios/${scenarioId}`, null, cb),

    lockLine: (scenarioId, lineId, userId, cb) =>
      ajax("POST", `/api/scenarios/${scenarioId}/lines/${lineId}/lock`, { userId }, cb),

    updateLine: (scenarioId, lineId, userId, newText, cb) =>
      ajax("PUT", `/api/scenarios/${scenarioId}/lines/${lineId}`, { userId, newText }, cb),

    getDeltas: (scenarioId, since, cb) =>
      ajax("GET", `/api/scenarios/${scenarioId}/deltas?since=${encodeURIComponent(since)}`, null, cb),

    lockCharacter: (scenarioId, characterName, userId, cb) =>
      ajax("POST", `/api/scenarios/${scenarioId}/characters/lock`, { userId, characterName }, cb),

    updateCharacter: (scenarioId, userId, oldName, newName, cb) =>
      ajax("POST", `/api/scenarios/${scenarioId}/characters/update`, { userId, oldName, newName }, cb),
  };
})();

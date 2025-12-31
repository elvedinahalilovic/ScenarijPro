const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(express.json());
app.use(express.static(__dirname));

const DATA_DIR = path.join(__dirname, "data");
const SC_DIR = path.join(DATA_DIR, "scenarios");
const DELTAS_PATH = path.join(DATA_DIR, "deltas.json");

const locks = {
  lineLocksByUser: new Map(),      
  lineLocks: new Map(),            
  charLocksByScenario: new Map()   
};

function ensureDataFolders() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(SC_DIR)) fs.mkdirSync(SC_DIR, { recursive: true });
  if (!fs.existsSync(DELTAS_PATH)) fs.writeFileSync(DELTAS_PATH, "[]", "utf-8");
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const txt = fs.readFileSync(filePath, "utf-8");
    return JSON.parse(txt);
  } catch (e) {
    return fallback;
  }
}

function writeJsonSafe(filePath, obj) {
  fs.writeFileSync(filePath, JSON.stringify(obj, null, 2), "utf-8");
}

function scenarioPath(id) {
  return path.join(SC_DIR, `scenario-${id}.json`);
}

function scenarioExists(id) {
  return fs.existsSync(scenarioPath(id));
}

function loadScenario(id) {
  return readJsonSafe(scenarioPath(id), null);
}

function saveScenario(id, scenarioObj) {
  writeJsonSafe(scenarioPath(id), scenarioObj);
}

function loadDeltas() {
  return readJsonSafe(DELTAS_PATH, []);
}

function saveDeltas(deltasArr) {
  writeJsonSafe(DELTAS_PATH, deltasArr);
}

function unixSeconds() {
  return Math.floor(Date.now() / 1000);
}

function orderedContent(contentArr) {
  const map = new Map(contentArr.map(l => [l.lineId, l]));
  const pointedTo = new Set();
  contentArr.forEach(l => { if (l.nextLineId != null) pointedTo.add(l.nextLineId); });

  let head = null;
  for (const l of contentArr) {
    if (!pointedTo.has(l.lineId)) { head = l.lineId; break; }
  }
  if (head == null && contentArr.length > 0) head = contentArr[0].lineId;

  const result = [];
  const visited = new Set();
  let cur = head;

  while (cur != null && map.has(cur) && !visited.has(cur)) {
    visited.add(cur);
    const node = map.get(cur);
    result.push(node);
    cur = node.nextLineId;
  }

  for (const l of contentArr) {
    if (!visited.has(l.lineId)) result.push(l);
  }
  return result;
}

function extractWordsS2(text) {
  let t = String(text ?? "");
  t = t.replace(/<[^>]*>/g, " ");
  t = t.replace(/[,.]/g, " ");
  const raw = t.trim().length ? t.trim().split(/\s+/) : [];
  return raw.filter(tok => /\p{L}/u.test(tok));
}

function splitToWrappedLinesS2(text) {
  const words = extractWordsS2(text);
  if (words.length <= 20) return [String(text ?? "")];

  const out = [];
  for (let i = 0; i < words.length; i += 20) {
    out.push(words.slice(i, i + 20).join(" "));
  }
  return out;
}

function normalizeNewTextArrayS2(newTextArr) {
  const finalLines = [];
  for (const s of newTextArr) {
    const wrapped = splitToWrappedLinesS2(s);
    for (const w of wrapped) finalLines.push(w);
  }
  return finalLines;
}

function nextScenarioId() {
  const files = fs.existsSync(SC_DIR) ? fs.readdirSync(SC_DIR) : [];
  let maxId = 0;
  for (const f of files) {
    const m = /^scenario-(\d+)\.json$/.exec(f);
    if (m) maxId = Math.max(maxId, parseInt(m[1], 10));
  }
  return maxId + 1;
}

function nextLineIdForScenario(scenario) {
  const max = scenario.content.reduce((m, l) => Math.max(m, l.lineId), 0);
  return max + 1;
}

ensureDataFolders();

// POST /api/scenarios
app.post("/api/scenarios", (req, res) => {
  const titleRaw = req.body?.title;
  const title =
    (typeof titleRaw === "string" && titleRaw.trim().length > 0)
      ? titleRaw.trim()
      : "Neimenovani scenarij";

  const id = nextScenarioId();
  const scenario = {
    id,
    title,
    content: [{ lineId: 1, nextLineId: null, text: "" }]
  };

  saveScenario(id, scenario);
  return res.status(200).json(scenario);
});

// GET /api/scenarios/:scenarioId
app.get("/api/scenarios/:scenarioId", (req, res) => {
  const scenarioId = parseInt(req.params.scenarioId, 10);

  if (!scenarioExists(scenarioId)) {
    return res.status(404).json({ message: "Scenario ne postoji!" });
  }

  const scenario = loadScenario(scenarioId);
  scenario.content = orderedContent(scenario.content);
  return res.status(200).json(scenario);
});

// POST /api/scenarios/:scenarioId/lines/:lineId/lock
app.post("/api/scenarios/:scenarioId/lines/:lineId/lock", (req, res) => {
  const scenarioId = parseInt(req.params.scenarioId, 10);
  const lineId = parseInt(req.params.lineId, 10);
  const userId = parseInt(req.body?.userId, 10);

  if (!scenarioExists(scenarioId)) {
    return res.status(404).json({ message: "Scenario ne postoji!" });
  }

  const scenario = loadScenario(scenarioId);
  const line = scenario.content.find(l => l.lineId === lineId);
  if (!line) {
    return res.status(404).json({ message: "Linija ne postoji!" });
  }

  const key = `${scenarioId}:${lineId}`;
  const lockedBy = locks.lineLocks.get(key);

  if (lockedBy != null && lockedBy !== userId) {
    return res.status(409).json({ message: "Linija je vec zakljucana!" });
  }

  // ako user ima drugi lock, otključaj ga
  const prev = locks.lineLocksByUser.get(userId);
  if (prev && (prev.scenarioId !== scenarioId || prev.lineId !== lineId)) {
    const prevKey = `${prev.scenarioId}:${prev.lineId}`;
    if (locks.lineLocks.get(prevKey) === userId) locks.lineLocks.delete(prevKey);
    locks.lineLocksByUser.delete(userId);
  }

  locks.lineLocks.set(key, userId);
  locks.lineLocksByUser.set(userId, { scenarioId, lineId });

  return res.status(200).json({ message: "Linija je uspjesno zakljucana!" });
});

// PUT /api/scenarios/:scenarioId/lines/:lineId
app.put("/api/scenarios/:scenarioId/lines/:lineId", (req, res) => {
  const scenarioId = parseInt(req.params.scenarioId, 10);
  const lineId = parseInt(req.params.lineId, 10);
  const userId = parseInt(req.body?.userId, 10);
  const newText = req.body?.newText;

  if (!scenarioExists(scenarioId)) {
    return res.status(404).json({ message: "Scenario ne postoji!" });
  }

  if (!Array.isArray(newText) || newText.length === 0) {
    return res.status(400).json({ message: "Niz new_text ne smije biti prazan!" });
  }

  const scenario = loadScenario(scenarioId);
  const idx = scenario.content.findIndex(l => l.lineId === lineId);
  if (idx === -1) {
    return res.status(404).json({ message: "Linija ne postoji!" });
  }

  const key = `${scenarioId}:${lineId}`;
  const lockedBy = locks.lineLocks.get(key);

  if (lockedBy == null) {
    return res.status(409).json({ message: "Linija nije zakljucana!" });
  }
  if (lockedBy !== userId) {
    return res.status(409).json({ message: "Linija je vec zakljucana!" });
  }

  const finalLines = normalizeNewTextArrayS2(newText);

  const target = scenario.content[idx];
  const oldNext = target.nextLineId;

  target.text = String(finalLines[0]);

  const inserted = [];
  if (finalLines.length > 1) {
    let nextId = nextLineIdForScenario(scenario);

    target.nextLineId = nextId;

    for (let i = 1; i < finalLines.length; i++) {
      const currentId = nextId;
      nextId++;

      const isLast = (i === finalLines.length - 1);
      const node = {
        lineId: currentId,
        nextLineId: isLast ? oldNext : nextId,
        text: String(finalLines[i])
      };

      scenario.content.push(node);
      inserted.push(node);
    }
  } else {
    target.nextLineId = oldNext;
  }

  saveScenario(scenarioId, scenario);

  const ts = unixSeconds();
  const deltas = loadDeltas();

  deltas.push({
    scenarioId,
    type: "line_update",
    lineId: target.lineId,
    nextLineId: target.nextLineId,
    content: target.text,
    timestamp: ts
  });

  for (const n of inserted) {
    deltas.push({
      scenarioId,
      type: "line_update",
      lineId: n.lineId,
      nextLineId: n.nextLineId,
      content: n.text,
      timestamp: ts
    });
  }

  saveDeltas(deltas);
  locks.lineLocks.delete(key);
  const prev = locks.lineLocksByUser.get(userId);
  if (prev && prev.scenarioId === scenarioId && prev.lineId === lineId) {
    locks.lineLocksByUser.delete(userId);
  }

  return res.status(200).json({ message: "Linija je uspjesno azurirana!" });
});

// POST /api/scenarios/:scenarioId/characters/lock
app.post("/api/scenarios/:scenarioId/characters/lock", (req, res) => {
  const scenarioId = parseInt(req.params.scenarioId, 10);
  const userId = parseInt(req.body?.userId, 10);
  const characterName = String(req.body?.characterName ?? "").trim();

  if (!scenarioExists(scenarioId)) {
    return res.status(404).json({ message: "Scenario ne postoji!" });
  }

  if (characterName.length === 0) {
    return res.status(409).json({ message: "Konflikt! Ime lika je vec zakljucano!" });
  }

  if (!locks.charLocksByScenario.has(scenarioId)) {
    locks.charLocksByScenario.set(scenarioId, new Map());
  }

  const map = locks.charLocksByScenario.get(scenarioId);
  const lockedBy = map.get(characterName);

  if (lockedBy != null && lockedBy !== userId) {
    return res.status(409).json({ message: "Konflikt! Ime lika je vec zakljucano!" });
  }

  map.set(characterName, userId);
  return res.status(200).json({ message: "Ime lika je uspjesno zakljucano!" });
});
function lineContainsName(lineText, name) {
  
  return String(lineText ?? "").includes(String(name ?? ""));
}
// POST /api/scenarios/:scenarioId/characters/update
app.post("/api/scenarios/:scenarioId/characters/update", (req, res) => {
  const scenarioId = parseInt(req.params.scenarioId, 10);
  const userId = parseInt(req.body?.userId, 10);
  const oldName = String(req.body?.oldName ?? "").trim();
  const newName = String(req.body?.newName ?? "").trim();

  if (!scenarioExists(scenarioId)) {
    return res.status(404).json({ message: "Scenario ne postoji!" });
  }

  if (!oldName || !newName) {
    return res.status(400).json({ message: "oldName i newName su obavezni." });
  }

  
  const map = locks.charLocksByScenario.get(scenarioId) || new Map();
  const lockedBy = map.get(oldName);

  // mora biti zaključano od ovog usera (da B ne može otključati A)
  if (lockedBy == null || lockedBy !== userId) {
    return res.status(409).json({ message: "Konflikt! Ime lika je vec zakljucano!" });
  }

  const scenario = loadScenario(scenarioId);

  // ako neka linija sadrži oldName i zaključana je od drugog usera 409
  for (const line of scenario.content) {
    if (!lineContainsName(line.text, oldName)) continue;

    const lineKey = `${scenarioId}:${line.lineId}`;
    const lineLockedBy = locks.lineLocks.get(lineKey);

    if (lineLockedBy != null && lineLockedBy !== userId) {
      return res.status(409).json({
        message: "Konflikt! Linija koja sadrzi ime lika je zakljucana od drugog korisnika!"
      });
    }
  }

  //ako nema konflikta, rename u svim linijama
  for (const line of scenario.content) {
    line.text = String(line.text).split(oldName).join(newName);
  }

  saveScenario(scenarioId, scenario);

  const deltas = loadDeltas();
  deltas.push({
    scenarioId,
    type: "char_rename",
    oldName,
    newName,
    timestamp: unixSeconds()
  });
  saveDeltas(deltas);

  map.delete(oldName);
  locks.charLocksByScenario.set(scenarioId, map);

  return res.status(200).json({ message: "Ime lika je uspjesno promijenjeno!" });
});


// GET /api/scenarios/:scenarioId/deltas?since=...
app.get("/api/scenarios/:scenarioId/deltas", (req, res) => {
  const scenarioId = parseInt(req.params.scenarioId, 10);
  const since = parseInt(req.query.since ?? "0", 10);

  if (!scenarioExists(scenarioId)) {
    return res.status(404).json({ message: "Scenario ne postoji!" });
  }

  const deltas = loadDeltas()
    .filter(d => d.scenarioId === scenarioId && typeof d.timestamp === "number" && d.timestamp > since)
    .sort((a, b) => a.timestamp - b.timestamp);

  return res.status(200).json({ deltas });
});

app.listen(3000, () => console.log("http://localhost:3000"));

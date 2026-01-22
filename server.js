const express = require("express");
const { Op } = require("sequelize");
const { sequelize, Sequelize, Scenario, Line, Delta, Checkpoint } = require("./baza");

const app = express();
app.use(express.json());
app.use(express.static(__dirname)); 
const locks = {
  lineLocksByUser: new Map(), 
  lineLocks: new Map(),       
  charLocksByScenario: new Map() 
};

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
  for (let i = 0; i < words.length; i += 20) out.push(words.slice(i, i + 20).join(" "));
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

async function scenarioExistsDb(scenarioId) {
  const s = await Scenario.findByPk(scenarioId);
  return !!s;
}

async function getNextLineIdForScenario(scenarioId) {
  const maxLineId = await Line.max("lineId", { where: { scenarioId } });
  return (Number.isFinite(maxLineId) ? maxLineId : 0) + 1;
}

function lineContainsName(lineText, name) {
  return String(lineText ?? "").includes(String(name ?? ""));
}

// RUTA A: POST /api/scenarios
app.post("/api/scenarios", async (req, res) => {
  try {
    const titleRaw = req.body?.title;
    const title =
      (typeof titleRaw === "string" && titleRaw.trim().length > 0)
        ? titleRaw.trim()
        : "Neimenovani scenarij";

    const scenario = await Scenario.create({ title });

    await Line.create({
      scenarioId: scenario.id,
      lineId: 1,
      nextLineId: null,
      text: ""
    });

    return res.status(200).json({
      id: scenario.id,
      title: scenario.title,
      content: [{ lineId: 1, nextLineId: null, text: "" }]
    });
  } catch (e) {
    return res.status(500).json({ message: "Server error." });
  }
});

// GET /api/scenarios/:scenarioId
app.get("/api/scenarios/:scenarioId", async (req, res) => {
  try {
    const scenarioId = parseInt(req.params.scenarioId, 10);

    const scenario = await Scenario.findByPk(scenarioId);
    if (!scenario) {
      return res.status(404).json({ message: "Scenario ne postoji!" });
    }

    const lines = await Line.findAll({
      where: { scenarioId },
      attributes: ["lineId", "nextLineId", "text"]
    });

    const content = orderedContent(lines.map(l => ({
      lineId: l.lineId,
      nextLineId: l.nextLineId,
      text: l.text
    })));

    return res.status(200).json({ id: scenario.id, title: scenario.title, content });
  } catch (e) {
    return res.status(500).json({ message: "Server error." });
  }
});

// POST /api/scenarios/:scenarioId/lines/:lineId/lock
app.post("/api/scenarios/:scenarioId/lines/:lineId/lock", async (req, res) => {
  try {
    const scenarioId = parseInt(req.params.scenarioId, 10);
    const lineId = parseInt(req.params.lineId, 10);
    const userId = parseInt(req.body?.userId, 10);

    if (!(await scenarioExistsDb(scenarioId))) {
      return res.status(404).json({ message: "Scenario ne postoji!" });
    }

    const line = await Line.findOne({ where: { scenarioId, lineId } });
    if (!line) {
      return res.status(404).json({ message: "Linija ne postoji!" });
    }

    const key = `${scenarioId}:${lineId}`;
    const lockedBy = locks.lineLocks.get(key);

    if (lockedBy != null && lockedBy !== userId) {
      return res.status(409).json({ message: "Linija je vec zakljucana!" });
    }

    const prev = locks.lineLocksByUser.get(userId);
    if (prev && (prev.scenarioId !== scenarioId || prev.lineId !== lineId)) {
      const prevKey = `${prev.scenarioId}:${prev.lineId}`;
      if (locks.lineLocks.get(prevKey) === userId) locks.lineLocks.delete(prevKey);
      locks.lineLocksByUser.delete(userId);
    }

    locks.lineLocks.set(key, userId);
    locks.lineLocksByUser.set(userId, { scenarioId, lineId });

    return res.status(200).json({ message: "Linija je uspjesno zakljucana!" });
  } catch (e) {
    return res.status(500).json({ message: "Server error." });
  }
});

// PUT /api/scenarios/:scenarioId/lines/:lineId
app.put("/api/scenarios/:scenarioId/lines/:lineId", async (req, res) => {
  try {
    const scenarioId = parseInt(req.params.scenarioId, 10);
    const lineId = parseInt(req.params.lineId, 10);
    const userId = parseInt(req.body?.userId, 10);
    const newText = req.body?.newText;

    if (!(await scenarioExistsDb(scenarioId))) {
      return res.status(404).json({ message: "Scenario ne postoji!" });
    }
    if (!Array.isArray(newText) || newText.length === 0) {
      return res.status(400).json({ message: "Niz new_text ne smije biti prazan!" });
    }

    const key = `${scenarioId}:${lineId}`;
    const lockedBy = locks.lineLocks.get(key);

    if (lockedBy == null) {
      return res.status(409).json({ message: "Linija nije zakljucana!" });
    }
    if (lockedBy !== userId) {
      return res.status(409).json({ message: "Linija je vec zakljucana!" });
    }

    const target = await Line.findOne({ where: { scenarioId, lineId } });
    if (!target) {
      return res.status(404).json({ message: "Linija ne postoji!" });
    }

    const finalLines = normalizeNewTextArrayS2(newText);
    const oldNext = target.nextLineId;

    target.text = String(finalLines[0]);

    const inserted = [];
    if (finalLines.length > 1) {
      let nextId = await getNextLineIdForScenario(scenarioId);

      target.nextLineId = nextId;

      for (let i = 1; i < finalLines.length; i++) {
        const currentId = nextId;
        nextId++;

        const isLast = (i === finalLines.length - 1);
        const node = await Line.create({
          scenarioId,
          lineId: currentId,
          nextLineId: isLast ? oldNext : nextId,
          text: String(finalLines[i])
        });
        inserted.push(node);
      }
    } else {
      target.nextLineId = oldNext;
    }

    await target.save();

    const ts = unixSeconds();

    await Delta.create({
      scenarioId,
      type: "line_update",
      lineId: target.lineId,
      nextLineId: target.nextLineId,
      content: target.text,
      timestamp: ts
    });

    for (const n of inserted) {
      await Delta.create({
        scenarioId,
        type: "line_update",
        lineId: n.lineId,
        nextLineId: n.nextLineId,
        content: n.text,
        timestamp: ts
      });
    }

    // otključaj
    locks.lineLocks.delete(key);
    const prev = locks.lineLocksByUser.get(userId);
    if (prev && prev.scenarioId === scenarioId && prev.lineId === lineId) {
      locks.lineLocksByUser.delete(userId);
    }

    return res.status(200).json({ message: "Linija je uspjesno azurirana!" });
  } catch (e) {
    return res.status(500).json({ message: "Server error." });
  }
});

// POST /api/scenarios/:scenarioId/characters/lock
app.post("/api/scenarios/:scenarioId/characters/lock", async (req, res) => {
  try {
    const scenarioId = parseInt(req.params.scenarioId, 10);
    const userId = parseInt(req.body?.userId, 10);
    const characterName = String(req.body?.characterName ?? "").trim();

    if (!(await scenarioExistsDb(scenarioId))) {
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
  } catch (e) {
    return res.status(500).json({ message: "Server error." });
  }
});

// POST /api/scenarios/:scenarioId/characters/update
app.post("/api/scenarios/:scenarioId/characters/update", async (req, res) => {
  try {
    const scenarioId = parseInt(req.params.scenarioId, 10);
    const userId = parseInt(req.body?.userId, 10);
    const oldName = String(req.body?.oldName ?? "").trim();
    const newName = String(req.body?.newName ?? "").trim();

    if (!(await scenarioExistsDb(scenarioId))) {
      return res.status(404).json({ message: "Scenario ne postoji!" });
    }
    if (!oldName || !newName) {
      return res.status(400).json({ message: "oldName i newName su obavezni." });
    }

    const map = locks.charLocksByScenario.get(scenarioId) || new Map();
    const lockedBy = map.get(oldName);

    if (lockedBy == null || lockedBy !== userId) {
      return res.status(409).json({ message: "Konflikt! Ime lika je vec zakljucano!" });
    }

    const lines = await Line.findAll({
      where: { scenarioId },
      attributes: ["id", "lineId", "text", "nextLineId"]
    });

    for (const line of lines) {
      if (!lineContainsName(line.text, oldName)) continue;

      const lineKey = `${scenarioId}:${line.lineId}`;
      const lineLockedBy = locks.lineLocks.get(lineKey);

      if (lineLockedBy != null && lineLockedBy !== userId) {
        return res.status(409).json({
          message: "Konflikt! Linija koja sadrzi ime lika je zakljucana od drugog korisnika!"
        });
      }
    }

    for (const ln of lines) {
      const oldText = String(ln.text ?? "");
      const newText = oldText.split(oldName).join(newName);
      if (newText !== oldText) {
        ln.text = newText;
        await ln.save(); 
      }
    }

    await Delta.create({
      scenarioId,
      type: "char_rename",
      oldName,
      newName,
      timestamp: unixSeconds()
    });

    map.delete(oldName);
    locks.charLocksByScenario.set(scenarioId, map);

    return res.status(200).json({ message: "Ime lika je uspjesno promijenjeno!" });
  } catch (e) {
    console.log(e);
    return res.status(500).json({ message: "Server error." });
  }
});
// GET /api/scenarios/:scenarioId/deltas?since=...
app.get("/api/scenarios/:scenarioId/deltas", async (req, res) => {
  try {
    const scenarioId = parseInt(req.params.scenarioId, 10);
    const since = parseInt(req.query.since ?? "0", 10);

    if (!(await scenarioExistsDb(scenarioId))) {
      return res.status(404).json({ message: "Scenario ne postoji!" });
    }

    const deltas = await Delta.findAll({
      where: {
        scenarioId,
        timestamp: { [Op.gt]: since }
      },
      order: [["timestamp", "ASC"], ["id", "ASC"]]
    });

    return res.status(200).json({ deltas });
  } catch (e) {
    return res.status(500).json({ message: "Server error." });
  }
});

// S4 NOVE RUTE
// POST /api/scenarios/:scenarioId/checkpoint
app.post("/api/scenarios/:scenarioId/checkpoint", async (req, res) => {
  try {
    const scenarioId = parseInt(req.params.scenarioId, 10);

    const scenario = await Scenario.findByPk(scenarioId);
    if (!scenario) {
      return res.status(404).json({ message: "Scenario ne postoji!" });
    }

    await Checkpoint.create({
      scenarioId,
      timestamp: unixSeconds()
    });

    return res.status(200).json({ message: "Checkpoint je uspjesno kreiran!" });
  } catch (e) {
    return res.status(500).json({ message: "Server error." });
  }
});

// GET /api/scenarios/:scenarioId/checkpoints
app.get("/api/scenarios/:scenarioId/checkpoints", async (req, res) => {
  try {
    const scenarioId = parseInt(req.params.scenarioId, 10);

    const scenario = await Scenario.findByPk(scenarioId);
    if (!scenario) {
      return res.status(404).json({ message: "Scenario ne postoji!" });
    }

    const cps = await Checkpoint.findAll({
      where: { scenarioId },
      attributes: ["id", "timestamp"],
      order: [["timestamp", "ASC"], ["id", "ASC"]]
    });

    return res.status(200).json(cps);
  } catch (e) {
    return res.status(500).json({ message: "Server error." });
  }
});

// GET /api/scenarios/:scenarioId/restore/:checkpointId
app.get("/api/scenarios/:scenarioId/restore/:checkpointId", async (req, res) => {
  try {
    const scenarioId = parseInt(req.params.scenarioId, 10);
    const checkpointId = parseInt(req.params.checkpointId, 10);

    const scenario = await Scenario.findByPk(scenarioId);
    if (!scenario) {
      return res.status(404).json({ message: "Scenario ne postoji!" });
    }

    const cp = await Checkpoint.findOne({ where: { id: checkpointId, scenarioId } });
    if (!cp) {
      // postavka ne traži eksplicitno 404 za checkpoint, ali je logično
      return res.status(404).json({ message: "Checkpoint ne postoji!" });
    }

    const ts = cp.timestamp;

    const map = new Map();
    map.set(1, { lineId: 1, nextLineId: null, text: "" });

    const deltas = await Delta.findAll({
      where: {
        scenarioId,
        timestamp: { [Op.lte]: ts }
      },
      order: [["timestamp", "ASC"], ["id", "ASC"]]
    });

    for (const d of deltas) {
      if (d.type === "line_update") {
        const lid = d.lineId;
        if (lid == null) continue;

        if (!map.has(lid)) {
          map.set(lid, { lineId: lid, nextLineId: null, text: "" });
        }
        const obj = map.get(lid);
        obj.text = String(d.content ?? "");
        obj.nextLineId = (d.nextLineId === undefined ? obj.nextLineId : d.nextLineId);
      } else if (d.type === "char_rename") {
        const oldName = String(d.oldName ?? "");
        const newName = String(d.newName ?? "");
        if (!oldName) continue;

        for (const obj of map.values()) {
          obj.text = String(obj.text).split(oldName).join(newName);
        }
      }
    }

    const content = orderedContent(Array.from(map.values()));
    return res.status(200).json({ id: scenario.id, title: scenario.title, content });
  } catch (e) {
    return res.status(500).json({ message: "Server error." });
  }
});

// Za Spiralu 3 testove
async function seedForS3Tests() {
  await Scenario.create({
    id: 1,
    title: "Potraga za izgubljenim ključem"
  });

  await Line.bulkCreate([
    { lineId: 1, nextLineId: 2, text: "NARATOR: Sunce je polako zalazilo nad starim gradom.", scenarioId: 1 },
    { lineId: 2, nextLineId: 3, text: "ALICE: Jesi li siguran da je ključ ostao u biblioteci?", scenarioId: 1 },
    { lineId: 3, nextLineId: 4, text: "BOB: To je posljednje mjesto gdje sam ga vidio prije nego što je pala noć.", scenarioId: 1 },
    { lineId: 4, nextLineId: 5, text: "ALICE: Moramo požuriti prije nego što čuvar zaključa glavna vrata.", scenarioId: 1 },
    { lineId: 5, nextLineId: 6, text: "BOB: Čekaj, čuješ li taj zvuk iza polica?", scenarioId: 1 },
    { lineId: 6, nextLineId: null, text: "NARATOR: Iz sjene se polako pojavila nepoznata figura.", scenarioId: 1 }
  ]);

  await Delta.bulkCreate([
    { scenarioId: 1, type: "line_update", lineId: 1, nextLineId: 2, content: "NARATOR: Sunce je polako zalazilo nad starim gradom.", timestamp: 1736520000 },
    { scenarioId: 1, type: "line_update", lineId: 2, nextLineId: 3, content: "ALICE: Jesi li siguran da je ključ ostao u biblioteci?", timestamp: 1736520010 },
    { scenarioId: 1, type: "line_update", lineId: 3, nextLineId: 4, content: "BOB: To je posljednje mjesto gdje sam ga vidio prije nego što je pala noć.", timestamp: 1736520020 },
    { scenarioId: 1, type: "line_update", lineId: 4, nextLineId: 5, content: "ALICE: Moramo požuriti prije nego što čuvar zaključa glavna vrata.", timestamp: 1736520030 },
    { scenarioId: 1, type: "line_update", lineId: 5, nextLineId: 6, content: "BOB: Čekaj, čuješ li taj zvuk iza polica?", timestamp: 1736520040 },
    { scenarioId: 1, type: "line_update", lineId: 6, nextLineId: null, content: "NARATOR: Iz sjene se polako pojavila nepoznata figura.", timestamp: 1736520050 },
    { scenarioId: 1, type: "char_rename", oldName: "BOB", newName: "ROBERT", timestamp: 1736520100 }
  ]);
}

(async () => {
  try {
    await sequelize.authenticate();
    await sequelize.sync({ force: true });
    await seedForS3Tests();
    app.listen(3000, () => console.log("http://localhost:3000"));
  } catch (e) {
    console.error("DB init error:", e);
    process.exit(1);
  }
})();

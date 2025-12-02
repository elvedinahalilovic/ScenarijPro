let EditorTeksta = function (divRef) {

  if (!divRef || !(divRef instanceof HTMLElement) || divRef.tagName !== "DIV") {
    throw new Error("Pogresan tip elementa!");
  }

  const ce = divRef.getAttribute("contenteditable");
  if (ce !== "true") {
    throw new Error("Neispravan DIV, ne posjeduje contenteditable atribut!");
  }
  //pomocne funkcije

  function trimLine(line) {
    if (!line) return "";
    return line.replace(/\s+/g, " ").trim();
  }

  function isEmptyLine(line) {
    return trimLine(line) === "";
  }

  function isLineInParens(line) {
    const t = trimLine(line);
    return t.length > 2 && t.startsWith("(") && t.endsWith(")");
  }

  function isLetter(ch) {
    const code = ch.toUpperCase();
    if (code >= "A" && code <= "Z") return true;
    const extra = "ČĆŠĐŽ";
    return extra.indexOf(code) !== -1;
  }

  function isUpperLettersAndSpaces(line) {
    const t = trimLine(line);
    if (t === "") return false;
    let hasLetter = false;
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (ch === " ") continue;
      if (!isLetter(ch)) return false;
      if (ch !== ch.toUpperCase()) return false;
      hasLetter = true;
    }
    return hasLetter;
  }

  function isSceneTitle(line) {
    const t = trimLine(line);
    if (!(t.startsWith("INT.") || t.startsWith("EXT."))) return false;

    const dashIndex = t.indexOf(" - ");
    if (dashIndex === -1) return false;

    const afterDash = t.substring(dashIndex + 3).trim();
    const parts = afterDash.split(" ");
    if (parts.length === 0) return false;
    const firstWord = parts[0];
    const validTimes = ["DAY", "NIGHT", "AFTERNOON", "MORNING", "EVENING"];
    return validTimes.indexOf(firstWord) !== -1;
  }

  function isRoleCandidate(line) {
    const t = trimLine(line);
    return isUpperLettersAndSpaces(t) && !isSceneTitle(t);
  }

  function isValidRoleAt(lines, idx) {
    if (!isRoleCandidate(lines[idx])) return false;

    const target = trimLine(lines[idx]);
    const n = lines.length;
    let j = idx + 1;
    let imaGovor = false;

    while (j < n) {
      const l = lines[j];
      const t = trimLine(l);

      if (isSceneTitle(l)) break;
      if (isRoleCandidate(l)) break;
      if (isEmptyLine(l)) break;

      if (isLineInParens(l)) {
        j++;
        continue;
      }
      imaGovor = true;
      j++;
    }

    return imaGovor;
  }

  function parseTxt() {
    const text = divRef.innerText || "";
    const pomocna = text.replace(/\r\n/g, "\n");
    const lines = pomocna.split("\n");
    const n = lines.length;
    const scenes = [];
    const roleFreq = {};

    let currentScene = null;
    let sceneReplicaCounter = 0;
    let segmentCounter = 0;
    let currentSegment = null;
    let actionSinceLastBlock = false;

    function startNewScene(title) {
      currentScene = {
        title: title,
        blocks: [],
        segments: [] 
      };
      scenes.push(currentScene);
      sceneReplicaCounter = 0;
      segmentCounter = 0;
      currentSegment = null;
      actionSinceLastBlock = false;
    }

    let i = 0;
    while (i < n) {
      const line = lines[i];
      const trimmed = trimLine(line);
      if (isSceneTitle(line)) {
        startNewScene(trimmed);
        i++;
        continue;
      }
     if (!currentScene) {
        startNewScene("SCENE 1");
      }
      if (isValidRoleAt(lines, i)) {
        const roleName = trimLine(lines[i]); 
        if (!roleFreq[roleName]) roleFreq[roleName] = 0;
        roleFreq[roleName]++;

        let j = i + 1;
        const speechLines = [];
        while (j < n) {
          const l2 = lines[j];

          if (isSceneTitle(l2)) break;
          if (isValidRoleAt(lines, j)) break;
          if (isEmptyLine(l2)) break;

          if (isLineInParens(l2)) {
            j++;
            continue;
          }
          speechLines.push(trimLine(l2));
          j++;
        }

        if (speechLines.length > 0) {
          sceneReplicaCounter++;
          const block = {
            role: roleName,
            lines: speechLines,
            replicaIndexInScene: sceneReplicaCounter
          };
          currentScene.blocks.push(block);

          if (!currentSegment || actionSinceLastBlock) {
            segmentCounter++;
            currentSegment = {
              segmentIndex: segmentCounter,
              blocks: []
            };
            currentScene.segments.push(currentSegment);
          }
          currentSegment.blocks.push(block);
          actionSinceLastBlock = false;
        }

        i = j; 
        continue;
      }
      if (!isEmptyLine(line) && !isLineInParens(line)) {
        actionSinceLastBlock = true;
      }
      i++;
    }

    return { scenes: scenes, roleFreq: roleFreq };
  }

  // Metode modula

  function cleanToken(token) {
    let t = token;
    while (t.length > 0 && (t[0] === "." || t[0] === ",")) {
      t = t.substring(1);
    }
    while (t.length > 0 && (t[t.length - 1] === "." || t[t.length - 1] === ",")) {
      t = t.substring(0, t.length - 1);
    }
    return t;
  }

  function isNumberString(str) {
    if (str.length === 0) return false;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch < "0" || ch > "9") return false;
    }
    return true;
  }

  function isWordToken(token) {
    const cleaned = cleanToken(token);
    if (cleaned === "") return false;
    if (isNumberString(cleaned)) return false;
    let imaSlovo = false;
    for (let i = 0; i < cleaned.length; i++) {
      if (isLetter(cleaned[i])) {
        imaSlovo = true;
        break;
      }
    }
    return imaSlovo;
  }

  function brojRijeciUText(text) {
    const parts = text.split(/[\s.,!?;:]+/);
    let counter = 0;
    for (let i = 0; i < parts.length; i++) {
      if (isWordToken(parts[i])) counter++;
    }
    return counter;
  }

  function brojRijeciUElems(nodeList) {
    let counter = 0;
    for (let i = 0; i < nodeList.length; i++) {
      const txt = nodeList[i].innerText || "";
      counter += brojRijeciUText(txt);
    }
    return counter;
  }

  let dajBrojRijeci = function () {
    const allText = divRef.innerText || "";
    const ukupno = brojRijeciUText(allText);
    
    const boldElems = divRef.querySelectorAll("b, strong");
    const boldiranih = brojRijeciUElems(boldElems);
    
    const italicElems = divRef.querySelectorAll("i, em");
    const italic = brojRijeciUElems(italicElems);

    return {
      ukupno: ukupno,
      boldiranih: boldiranih,
      italic: italic
    };
  };

  let dajUloge = function () {
    const parsed = parseTxt();
    const scenes = parsed.scenes;

    const result = [];
    const seen = {};

    for (let s = 0; s < scenes.length; s++) {
      const sc = scenes[s];
      for (let b = 0; b < sc.blocks.length; b++) {
        const roleName = sc.blocks[b].role;
        if (!seen[roleName]) {
          seen[roleName] = true;
          result.push(roleName);
        }
      }
    }
    return result;
  };

  function editDistance(a, b) {
    const n = a.length;
    const m = b.length;
    const dp = [];

    for (let i = 0; i <= n; i++) {
      dp[i] = [];
      dp[i][0] = i;
    }
    for (let j = 0; j <= m; j++) {
      dp[0][j] = j;
    }

    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        const del = dp[i - 1][j] + 1;
        const ins = dp[i][j - 1] + 1;
        const sub = dp[i - 1][j - 1] + cost;
        let min = del;
        if (ins < min) min = ins;
        if (sub < min) min = sub;
        dp[i][j] = min;
      }
    }
    return dp[n][m];
  }

  function verySimilar(nameA, nameB) {
    const a = nameA.toUpperCase();
    const b = nameB.toUpperCase();
    const dist = editDistance(a, b);
    const lenA = a.length;
    const lenB = b.length;
    const long = lenA > 5 && lenB > 5;
    const limit = long ? 2 : 1;
    return dist <= limit;
  }

  let pogresnaUloga = function () {
    const parsed = parseTxt();
    const freq = parsed.roleFreq;
    const names = Object.keys(freq);
    const resultSet = {};

    for (let i = 0; i < names.length; i++) {
      for (let j = 0; j < names.length; j++) {
        if (i === j) continue;
        const A = names[i];
        const B = names[j];
        const freqA = freq[A];
        const freqB = freq[B];

        if (verySimilar(A, B) && freqB >= 4 && freqB >= freqA + 3) {
          resultSet[A] = true;
        }
      }
    }

    return Object.keys(resultSet);
  };

  let brojLinijaTeksta = function (uloga) {
    if (!uloga) return 0;
    const target = uloga.toUpperCase().trim();
    const parsed = parseTxt();
    const scenes = parsed.scenes;
    let count = 0;

    for (let s = 0; s < scenes.length; s++) {
      const sc = scenes[s];
      for (let b = 0; b < sc.blocks.length; b++) {
        const block = sc.blocks[b];
        if (block.role === target) {
          count += block.lines.length;
        }
      }
    }
    return count;
  };

  let scenarijUloge = function (uloga) {
    if (!uloga) return [];
    const target = uloga.toUpperCase().trim();
    const parsed = parseTxt();
    const scenes = parsed.scenes;
    const result = [];

    for (let s = 0; s < scenes.length; s++) {
      const sc = scenes[s];
      for (let segIndex = 0; segIndex < sc.segments.length; segIndex++) {
        const seg = sc.segments[segIndex];
        const blocks = seg.blocks;

        for (let i = 0; i < blocks.length; i++) {
          const block = blocks[i];
          if (block.role !== target) continue;

          const prevBlock = (i > 0) ? blocks[i - 1] : null;
          const nextBlock = (i < blocks.length - 1) ? blocks[i + 1] : null;

          const item = {
            scena: sc.title,
            pozicijaUTekstu: block.replicaIndexInScene,
            prethodni: prevBlock ? {
              uloga: prevBlock.role,
              linije: prevBlock.lines.slice()
            } : null,
            trenutni: {
              uloga: block.role,
              linije: block.lines.slice()
            },
            sljedeci: nextBlock ? {
              uloga: nextBlock.role,
              linije: nextBlock.lines.slice()
            } : null
          };

          result.push(item);
        }
      }
    }

    return result;
  };

  let grupisiUloge = function () {
    const parsed = parseTxt();
    const scenes = parsed.scenes;
    const groups = [];

    for (let s = 0; s < scenes.length; s++) {
      const sc = scenes[s];

      if (!sc.segments || sc.segments.length === 0) continue;

      for (let k = 0; k < sc.segments.length; k++) {
        const seg = sc.segments[k];
        const seen = {};
        const uloge = [];

        for (let b = 0; b < seg.blocks.length; b++) {
          const roleName = seg.blocks[b].role;
          if (!seen[roleName]) {
            seen[roleName] = true;
            uloge.push(roleName);
          }
        }

        if (uloge.length === 0) continue;

        groups.push({
          scena: sc.title,
          segment: seg.segmentIndex,
          uloge: uloge
        });
      }
    }

    return groups;
  };

  let formatirajTekst = function (komanda) {
    const dozvoljene = ["bold", "italic", "underline"];
    if (dozvoljene.indexOf(komanda) === -1) return false;

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return false;
    if (sel.isCollapsed) return false;

    const range = sel.getRangeAt(0);
    const common = range.commonAncestorContainer;
    if (!divRef.contains(common)) {
      return false;
    }

    document.execCommand(komanda, false, null);
    return true;
  };
  return {
    dajBrojRijeci: dajBrojRijeci,
    dajUloge: dajUloge,
    pogresnaUloga: pogresnaUloga,
    brojLinijaTeksta: brojLinijaTeksta,
    scenarijUloge: scenarijUloge,
    grupisiUloge: grupisiUloge,
    formatirajTekst: formatirajTekst
  };
};

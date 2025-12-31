let editor;
document.addEventListener("DOMContentLoaded", function () {
  const div = document.getElementById("divEditor");
  const porukeDiv = document.getElementById("poruke");

  function showMessage(msg, obj) {
    porukeDiv.innerText = obj ? (msg + "\n" + JSON.stringify(obj, null, 2)) : msg;
  }

  let scenarioId = null;
  let activeLineId = null;
  let lastSince = 0;
  let pollHandle = null;

  // za testiranje vise userId 
 let userId = parseInt(sessionStorage.getItem("wt_userId") || "", 10);
if (!userId) {
  userId = Math.floor(Math.random() * 100000) + 1;
  sessionStorage.setItem("wt_userId", String(userId));
}

  try {
    editor = EditorTeksta(div);
  } catch (e) {
    console.error(e);
    showMessage("Greška pri inicijalizaciji editora: " + e.message);
    return;
  }

 function renderScenario(sc) {
    div.innerHTML = ""; 

    (sc.content || []).forEach((ln) => {
      const lineEl = document.createElement("div");
      lineEl.className = "wt-line";
      lineEl.setAttribute("data-lineid", ln.lineId);
      lineEl.textContent = ln.text ?? "";
      div.appendChild(lineEl);
    });

    highlightActiveLine();
  }

  function getLineElement(lineId) {
    return div.querySelector(`.wt-line[data-lineid="${lineId}"]`);
  }

  function highlightActiveLine() {
    const all = div.querySelectorAll(".wt-line");
    all.forEach(el => (el.style.outline = "none"));

    if (activeLineId != null) {
      const el = getLineElement(activeLineId);
      if (el) el.style.outline = "2px solid #5b3fff66";
    }
  }

  function startPolling() {
    if (pollHandle) clearInterval(pollHandle);

    pollHandle = setInterval(() => {
      if (!scenarioId) return;

      PoziviAjax.getDeltas(scenarioId, lastSince, (status, data) => {
        if (status !== 200) return;

        const deltas = data?.deltas || [];
        if (deltas.length === 0) return;

        lastSince = deltas[deltas.length - 1].timestamp;
        PoziviAjax.getScenario(scenarioId, (s2, sc) => {
          if (s2 === 200) renderScenario(sc);
        });
      });
    }, 2000);
  }

  const btnCreateScenario = document.getElementById("btnCreateScenario");
  if (btnCreateScenario) {
    btnCreateScenario.addEventListener("click", function () {
      const defaultTitle =
        document.querySelector(".project-title")?.innerText?.trim() || "";

      const titleFromUser = prompt("Unesi naslov scenarija:", defaultTitle);
      if (titleFromUser === null) return; // cancel

      PoziviAjax.postScenario(titleFromUser, (status, data) => {
        if (status === 200) {
          scenarioId = data.id;
          lastSince = 0;
          activeLineId = null;

          renderScenario(data);
          showMessage(`Scenarij kreiran (#${scenarioId}). userId=${userId}`, data);

          startPolling();
        } else {
          showMessage("Greška pri kreiranju scenarija.", data);
        }
      });
    });
  }
  //LOAD
  const btnLoadScenario = document.getElementById("btnLoadScenario");
if (btnLoadScenario) {
  btnLoadScenario.addEventListener("click", function () {
    const idStr = prompt("Unesi ID scenarija za učitavanje (npr. 1):", scenarioId ? String(scenarioId) : "1");
    if (idStr === null) return; 

    const id = parseInt(idStr, 10);
    if (!id || id <= 0) {
      showMessage("Neispravan ID scenarija.");
      return;
    }

    PoziviAjax.getScenario(id, (status, data) => {
      if (status === 200) {
        scenarioId = data.id;
        lastSince = 0;
        activeLineId = null;

        renderScenario(data);
        showMessage(`Učitan scenarij #${scenarioId}. userId=${userId}`, data);

        startPolling();
      } else {
        showMessage("Ne mogu učitati scenarij.", data);
      }
    });
  });
}

  div.addEventListener("click", function (ev) {
    const lineEl = ev.target.closest(".wt-line");
    if (!lineEl) return;

    if (!scenarioId) {
      showMessage("Prvo kreiraj scenarij.");
      return;
    }

    const lineId = parseInt(lineEl.getAttribute("data-lineid"), 10);
    if (!lineId) return;

    PoziviAjax.lockLine(scenarioId, lineId, userId, (status, data) => {
      if (status === 200) {
        activeLineId = lineId;
        highlightActiveLine();
        showMessage(`Zaključana linija ${lineId}.`);
      } else {
        showMessage(`Ne mogu zaključati liniju ${lineId}.`, data);
      }
    });
  });

  const btnSpasi = document.getElementById("btnSpasi");
  if (btnSpasi) {
    btnSpasi.addEventListener("click", function () {
      if (!scenarioId) return showMessage("Prvo kreiraj scenarij.");
      if (activeLineId == null) return showMessage("Klikni na liniju koju želiš urediti (lock).");

      const lineEl = getLineElement(activeLineId);
      if (!lineEl) return showMessage("Ne mogu pronaći aktivnu liniju.");

      const raw = lineEl.innerText ?? "";
      const newTextArr = raw.replace(/\r\n/g, "\n").split("\n");

      PoziviAjax.updateLine(scenarioId, activeLineId, userId, newTextArr, (status, data) => {
        if (status === 200) {
          showMessage(`Linija ${activeLineId} spašena i otključana.`);
          activeLineId = null;
          highlightActiveLine();

          PoziviAjax.getScenario(scenarioId, (s2, sc) => {
            if (s2 === 200) renderScenario(sc);
          });
        } else {
          showMessage("Greška pri spašavanju linije.", data);
        }
      });
    });
  }
const btnLik = document.getElementById("btnLik");
if (btnLik) {
  btnLik.addEventListener("click", function () {
    if (!scenarioId) return showMessage("Scenarij nije učitan.");

    const oldName = prompt("Staro ime lika (tačno kako piše):");
    if (!oldName) return;
  const newName = prompt("Novo ime lika:");
      if (!newName) return showMessage("Novo ime nije uneseno.");
    
    PoziviAjax.lockCharacter(scenarioId, oldName, userId, (s1, d1) => {
      if (s1 !== 200) return showMessage("Ne mogu zaključati ime lika.", d1);

      PoziviAjax.updateCharacter(scenarioId, userId, oldName, newName, (s2, d2) => {
        if (s2 === 200) {
          showMessage("Ime lika promijenjeno.");
          
          PoziviAjax.getScenario(scenarioId, (s3, sc) => {
            if (s3 === 200) renderScenario(sc);
          });
        } else {
          showMessage("Ne mogu promijeniti ime lika.", d2);
        }
      });
    });
  });
}
const btnLockLik = document.getElementById("btnLockLik");
if (btnLockLik) {
  btnLockLik.addEventListener("click", function () {
    if (!scenarioId) {
      return showMessage("Scenarij nije učitan.");
    }

    const characterName = prompt("Unesi ime lika koje želiš zaključati:");
    if (!characterName) {
      return showMessage("Ime lika nije uneseno.");
    }

    PoziviAjax.lockCharacter(scenarioId, characterName, userId, (status, data) => {
      if (status === 200) {
        showMessage(data.message);
      } else {
        
        showMessage("Greška pri zaključavanju lika.", data);
      }
    });
  });
}

  document.getElementById("btnBold").addEventListener("click", function () {
    if (!editor.formatirajTekst("bold")) showMessage("Odaberi tekst unutar editora za bold.");
  });

  document.getElementById("btnItalic").addEventListener("click", function () {
    if (!editor.formatirajTekst("italic")) showMessage("Odaberi tekst unutar editora za italic.");
  });

  document.getElementById("btnUnderline").addEventListener("click", function () {
    if (!editor.formatirajTekst("underline")) showMessage("Odaberi tekst unutar editora za underline.");
  });

  document.getElementById("btnBrojRijeci").addEventListener("click", function () {
    const rez = editor.dajBrojRijeci();
    showMessage("Broj riječi:", rez);
  });

  document.getElementById("btnUloge").addEventListener("click", function () {
    const uloge = editor.dajUloge();
    showMessage("Uloge: " + uloge.join(", "));
  });

  document.getElementById("btnPogresne").addEventListener("click", function () {
    const pogresne = editor.pogresnaUloga();
    if (pogresne.length === 0) showMessage("Nema potencijalno pogrešnih uloga.");
    else showMessage("Potencijalno pogrešne uloge: " + pogresne.join(", "));
  });

  document.getElementById("btnGrupe").addEventListener("click", function () {
    const grupe = editor.grupisiUloge();
    showMessage("Grupe uloga:", grupe);
  });

  const btnScenarij = document.getElementById("btnScenarij");
  if (btnScenarij) {
    btnScenarij.addEventListener("click", function () {
      const uloga = prompt("Unesi ime uloge:");
      if (!uloga) return showMessage("Niste unijeli ime uloge.");
      const rez = editor.scenarijUloge(uloga);
      if (!rez || rez.length === 0) showMessage(`Uloga "${uloga}" nije pronađena u scenariju.`);
      else showMessage(`Scenarij uloge "${uloga.toUpperCase().trim()}":`, rez);
    });
  }

  const btnBrojLinija = document.getElementById("btnBrojLinija");
  if (btnBrojLinija) {
    btnBrojLinija.addEventListener("click", function () {
      const uloga = prompt("Unesi ime uloge:");
      if (!uloga) return showMessage("Niste unijeli ime uloge.");
      const broj = editor.brojLinijaTeksta(uloga);
      showMessage(`Broj linija za "${uloga.toUpperCase().trim()}": ${broj}`);
    });
  }

  showMessage(`userId=${userId}. Klikni Novi scenarij. Kako biste zakljucali liniju potreban je klik na istu.`);
});

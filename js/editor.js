    let editor;
document.addEventListener("DOMContentLoaded", function () {
    const div = document.getElementById("divEditor");
    const porukeDiv = document.getElementById("poruke");

    function showMessage(msg, obj) {
        porukeDiv.innerText = msg + (obj ? " " + JSON.stringify(obj, null, 2) : "");
    }
    try {
        editor = EditorTeksta(div);
    } catch (e) {
        console.error(e);
        showMessage("Greška pri inicijalizaciji editora: " + e.message);
        return;
    }
    document.getElementById("btnBold").addEventListener("click", function () {
        if (!editor.formatirajTekst("bold")) {
            showMessage("Odaberi tekst unutar editora za bold.");
        }
    });

    document.getElementById("btnItalic").addEventListener("click", function () {
        if (!editor.formatirajTekst("italic")) {
            showMessage("Odaberi tekst unutar editora za italic.");
        }
    });

    document.getElementById("btnUnderline").addEventListener("click", function () {
        if (!editor.formatirajTekst("underline")) {
            showMessage("Odaberi tekst unutar editora za underline.");
        }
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
        if (pogresne.length === 0) {
            showMessage("Nema potencijalno pogrešnih uloga.");
        } else {
            showMessage("Potencijalno pogrešne uloge: " + pogresne.join(", "));
        }
    });

    document.getElementById("btnGrupe").addEventListener("click", function () {
        const grupe = editor.grupisiUloge();
        showMessage("Grupe uloga:", grupe);
    });
   
const btnScenarij = document.getElementById("btnScenarij");
    if (btnScenarij) {
        btnScenarij.addEventListener("click", function () {
            const uloga = prompt("Unesi ime uloge:");
            if (!uloga) {
                showMessage("Niste unijeli ime uloge.");
                return;
            }

            const rez = editor.scenarijUloge(uloga);

            if (!rez || rez.length === 0) {
                showMessage(`Uloga "${uloga}" nije pronađena u scenariju.`);
            } else {
                showMessage(`Scenarij uloge "${uloga.toUpperCase().trim()}":`, rez);
            }
        });
    }

    const btnBrojLinija = document.getElementById("btnBrojLinija");
    if (btnBrojLinija) {
        btnBrojLinija.addEventListener("click", function () {
            const uloga = prompt("Unesi ime uloge:");
            if (!uloga) {
                showMessage("Niste unijeli ime uloge.");
                return;
            }

            const broj = editor.brojLinijaTeksta(uloga);
            showMessage(`Broj linija za "${uloga.toUpperCase().trim()}": ${broj}`);
        });
    }

});

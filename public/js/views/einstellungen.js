// Einstellungen: Erscheinungsbild, Installation, KI-Zugang (optional), Datensicherung.
import { h, fill, field, icon, segmented, confirmDialog, todayISO } from '../ui.js';

const EINST_CSS = 'css/views/einstellungen.css';
const MAX_BACKUP_BYTES = 2 * 1024 * 1024;
const THEMES = [
  { value: 'nacht', label: 'Nacht' },
  { value: 'elfenbein', label: 'Elfenbein' },
  { value: 'auto', label: 'Automatisch' },
];

// Stylesheet der Ansicht genau einmal einhängen.
function ensureStyles() {
  if (document.querySelector(`link[href="${EINST_CSS}"]`)) return;
  document.head.appendChild(h('link', { rel: 'stylesheet', href: EINST_CSS }));
}

function errText(err, fallback) {
  return err && typeof err.message === 'string' && err.message ? err.message : fallback;
}

export async function render(root, ctx) {
  ensureStyles();

  const body = h('div', { class: 'stack einst' },
    themeCard(ctx),
    installCard(ctx),
    await aiCard(ctx),
    backupCard(ctx),
    h('p', { class: 'einst-foot muted' }, 'Makroküche · Deine Daten bleiben auf diesem Gerät.'));

  if (ctx.embedded === true) {
    fill(root, body);
    return;
  }
  fill(root,
    h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('div', { class: 'overline' }, 'Ich'),
        h('h1', { class: 'page-title' }, 'Einstellungen')),
      body));
}

function themeCard(ctx) {
  const current = (ctx.prefs && ctx.prefs.theme) || 'nacht';
  const seg = segmented(THEMES, current, async (value) => {
    try {
      ctx.applyTheme(value);
      await ctx.api.savePrefs({ theme: value });
    } catch (err) {
      ctx.toast(errText(err, 'Das Erscheinungsbild konnte nicht gespeichert werden.'), 'error');
    }
  });
  return h('section', { class: 'card stack einst-card' },
    h('h2', { class: 'card-title' }, 'Erscheinungsbild'),
    seg);
}

function installCard(ctx) {
  const install = ctx.install || {};
  const card = h('section', { class: 'card stack einst-card' },
    h('h2', { class: 'card-title' }, 'Als App installieren'));

  if (install.isStandalone) {
    card.appendChild(h('p', { class: 'hint' }, 'Bereits als App installiert.'));
    return card;
  }
  if (install.canPrompt) {
    const btn = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
      btn.disabled = true;
      try {
        const result = await install.prompt();
        if (result === 'accepted') ctx.toast('Makroküche wird installiert.', 'ok');
        else if (result === 'unavailable') ctx.toast('Die Installation ist hier nicht verfügbar.', 'warn');
      } catch (err) {
        ctx.toast(errText(err, 'Die Installation ist fehlgeschlagen.'), 'error');
      } finally {
        btn.disabled = false;
      }
    } }, icon('download', 18), ' Installieren');
    card.append(
      h('p', { class: 'muted' }, 'Lege Makroküche auf deinen Home-Bildschirm, dann öffnet sie sich wie eine App, auch offline.'),
      h('div', { class: 'row' }, btn));
    return card;
  }
  if (install.isIos) {
    card.append(
      h('p', { class: 'muted' }, 'Die Installation läuft über Safari. Die Seite muss in Safari geöffnet sein.'),
      h('ol', { class: 'einst-steps' },
        h('li', null, 'In Safari auf das Teilen-Symbol tippen (', icon('share', 18), ').'),
        h('li', null, '„Zum Home-Bildschirm“ wählen.'),
        h('li', null, '„Hinzufügen“ tippen.')));
    return card;
  }
  card.appendChild(h('p', { class: 'muted' }, 'Im Browser-Menü „App installieren“ oder „Zum Startbildschirm“ wählen.'));
  return card;
}

async function aiCard(ctx) {
  const card = h('section', { class: 'card stack einst-card einst-keys' }, h('h2', { class: 'card-title' }, 'KI-Zugang (optional)'));

  let settings = null;
  try {
    settings = await ctx.api.getSettings();
  } catch {
    settings = null;
  }
  if (!settings) {
    card.appendChild(h('p', { class: 'hint' }, 'Die KI-Einstellungen konnten nicht geladen werden. Lade die Seite neu, um es erneut zu versuchen.'));
    return card;
  }

  const s = {
    geminiKey: String(settings.geminiKey ?? ''),
    openrouterKey: String(settings.openrouterKey ?? ''),
    geminiModel: String(settings.geminiModel ?? ''),
    openrouterModel: String(settings.openrouterModel ?? ''),
  };
  let stored = { ...s };

  const geminiIn = h('input', { class: 'input', type: 'password', autocomplete: 'off', spellcheck: 'false', value: s.geminiKey });
  const openrouterIn = h('input', { class: 'input', type: 'password', autocomplete: 'off', spellcheck: 'false', value: s.openrouterKey });
  const gModelIn = h('input', { class: 'input', type: 'text', autocomplete: 'off', spellcheck: 'false', value: s.geminiModel });
  const oModelIn = h('input', { class: 'input', type: 'text', autocomplete: 'off', spellcheck: 'false', value: s.openrouterModel });
  const showBox = h('input', {
    type: 'checkbox',
    onchange: () => {
      const t = showBox.checked ? 'text' : 'password';
      geminiIn.type = t;
      openrouterIn.type = t;
    },
  });

  const saveBtn = h('button', { class: 'btn btn-primary', type: 'button', onclick: onSave }, 'Speichern');
  const testBtn = h('button', { class: 'btn btn-ghost', type: 'button', onclick: onTest }, 'KI testen');
  const clearBtn = h('button', { class: 'btn btn-danger btn-small', type: 'button', onclick: onClear }, 'Keys löschen');
  const result = h('div', { 'aria-live': 'polite' });

  card.append(
    h('p', { class: 'muted' }, 'Die App funktioniert vollständig ohne Keys. Trag sie ein, wenn du die Texterkennung mit KI nutzen willst. Die Keys bleiben nur in diesem Browser gespeichert und gehen ausschließlich an Google bzw. OpenRouter.'),
    field('Google-AI-Key (Gemini)', geminiIn, 'Kostenlos unter aistudio.google.com/apikey.'),
    field('OpenRouter-Key', openrouterIn, 'Kostenlos unter openrouter.ai/keys. Wird genutzt, wenn Gemini nicht antwortet.'),
    h('label', { class: 'einst-toggle' }, showBox, h('span', null, 'Keys anzeigen')),
    h('details', { class: 'einst-details' },
      h('summary', null, 'Erweitert'),
      h('div', { class: 'stack' },
        field('Gemini-Modell', gModelIn),
        field('OpenRouter-Modell', oModelIn),
        h('p', { class: 'hint' }, 'Nur ändern, wenn ein Modell nicht mehr verfügbar ist.'))),
    h('div', { class: 'row' }, saveBtn, testBtn, clearBtn),
    result);

  function collect() {
    return {
      geminiKey: geminiIn.value.trim(),
      openrouterKey: openrouterIn.value.trim(),
      geminiModel: gModelIn.value.trim(),
      openrouterModel: oModelIn.value.trim(),
    };
  }

  async function store(data) {
    const saved = await ctx.api.saveSettings(data);
    stored = saved && typeof saved === 'object' ? { ...data, ...saved } : { ...data };
  }

  async function onSave() {
    saveBtn.disabled = true;
    try {
      await store(collect());
      ctx.toast('KI-Zugang gespeichert', 'ok');
    } catch (err) {
      ctx.toast(errText(err, 'Die Einstellungen konnten nicht gespeichert werden.'), 'error');
    } finally {
      saveBtn.disabled = false;
    }
  }

  async function onTest() {
    testBtn.disabled = true;
    testBtn.textContent = 'Teste …';
    fill(result);
    try {
      await store(collect());
      const r = await ctx.api.parseIngredients('100 g Butter');
      const text = r.provider === 'gemini'
        ? 'Gemini antwortet.'
        : r.provider === 'openrouter'
          ? 'OpenRouter antwortet. (Gemini hat nicht geantwortet.)'
          : 'Keine KI erreichbar. Die App nutzt den eingebauten Parser.';
      const warnings = Array.isArray(r.warnings) ? r.warnings.filter(Boolean) : [];
      fill(result, h('div', { class: 'hint' },
        h('p', null, text),
        warnings.length ? h('ul', null, ...warnings.map((w) => h('li', null, String(w)))) : null));
    } catch (err) {
      ctx.toast(errText(err, 'Der KI-Test ist fehlgeschlagen.'), 'error');
    } finally {
      testBtn.disabled = false;
      testBtn.textContent = 'KI testen';
    }
  }

  async function onClear() {
    const ok = await confirmDialog('Beide Keys aus diesem Browser löschen?', 'Löschen');
    if (!ok) return;
    clearBtn.disabled = true;
    try {
      // Modelle bleiben erhalten, nur die Keys werden geleert.
      await store({ geminiKey: '', openrouterKey: '', geminiModel: stored.geminiModel, openrouterModel: stored.openrouterModel });
      geminiIn.value = '';
      openrouterIn.value = '';
      ctx.toast('Keys gelöscht', 'ok');
    } catch (err) {
      ctx.toast(errText(err, 'Die Keys konnten nicht gelöscht werden.'), 'error');
    } finally {
      clearBtn.disabled = false;
    }
  }

  return card;
}

function backupCard(ctx) {
  const exportBtn = h('button', { class: 'btn btn-primary', type: 'button', onclick: onExport }, icon('download', 18), ' Sicherung herunterladen');
  const fileIn = h('input', { class: 'input', type: 'file', accept: 'application/json,.json', onchange: onFile });

  async function onExport() {
    exportBtn.disabled = true;
    try {
      const data = await ctx.api.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = h('a', { href: url, download: `makrokueche-${todayISO()}.json`, style: { display: 'none' } });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      ctx.toast('Sicherung gespeichert', 'ok');
    } catch (err) {
      ctx.toast(errText(err, 'Die Sicherung konnte nicht erstellt werden.'), 'error');
    } finally {
      exportBtn.disabled = false;
    }
  }

  async function onFile() {
    const file = fileIn.files && fileIn.files[0];
    fileIn.value = '';
    if (!file) return;
    if (file.size > MAX_BACKUP_BYTES) {
      ctx.toast('Die Datei ist größer als 2 MB.', 'error');
      return;
    }
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      ctx.toast('Die Datei ist keine gültige Sicherung.', 'error');
      return;
    }
    const ok = await confirmDialog('Die Sicherung ersetzt alle Daten in diesem Browser. Fortfahren?', 'Ersetzen');
    if (!ok) return;
    try {
      await ctx.api.importData(data);
      ctx.toast('Daten eingespielt', 'ok');
      await ctx.refresh();
    } catch (err) {
      ctx.toast(errText(err, 'Die Sicherung konnte nicht eingespielt werden.'), 'error');
    }
  }

  return h('section', { class: 'card stack einst-card' },
    h('h2', { class: 'card-title' }, 'Daten sichern'),
    h('p', { class: 'muted' }, 'Deine Daten liegen nur in diesem Browser. Mit einer Sicherung ziehst du sie auf ein anderes Gerät um oder schützt sie davor, dass der Browser sie beim Aufräumen löscht. Die Keys sind nicht Teil der Sicherung.'),
    h('div', { class: 'row' }, exportBtn),
    field('Sicherung einspielen', fileIn, 'Nur Dateien aus dieser App (JSON, höchstens 2 MB).'));
}

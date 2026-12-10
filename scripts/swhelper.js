const MODULE_ID = "brianhelpers";
const FOG_SCALE = 0.25;
const ALPHA_THRESHOLD = 0.5;
const PRESERVE_EXISTING_UNDER_TILES = false;

Hooks.once("init", () => {
  const mod = game.modules.get(MODULE_ID);
  if (mod) {
    mod.api = {
      ...mod.api,
      openRevealFogDialog,
      revealFogOfWar
    };
  }
  registerItemActiveEffectsTab();
  injectVehicleCriticalButton();
  registerGenesysRangeScaleSetting();
  
  game.settings.register(MODULE_ID, "gmPromptAnswered", {
    name: "GM Optimal Settings Prompt Answered",
    scope: "world",
    config: false,
    type: Boolean,
    default: false
  });

  game.settings.register(MODULE_ID, "playerDefaultsApplied", {
    name: "Player Default Settings Applied",
    scope: "client",
    config: false,
    type: Boolean,
    default: false
  });

  game.settings.registerMenu(MODULE_ID, "optimalSettingsMenu", {
    name: "Check & Apply Optimal Settings",
    label: "Run Settings Check",
    hint: "Check module settings and optionally apply recommended settings for Brian Helpers.",
    icon: "fa-solid fa-sliders",
    type: BrianHelpersSettingsLauncher,
    restricted: true
  });
  
});

const VEHICLE_CRIT_FOLDER_NAME = "Vehicle Criticals";
const VEHICLE_CRIT_TOOL_NAME = "gfoe-vehicle-critical";

async function rollVehicleCriticalHit() {
  const token = canvas.tokens?.controlled?.at(0) || game.user.targets?.first();
  if (!token || !token.actor) {
    ui.notifications.warn("Select or target a vehicle token first.");
    return;
  }

  const folder = game.folders.find(
    (f) => f.type === "Item" && f.name === VEHICLE_CRIT_FOLDER_NAME
  );
  if (!folder || folder.contents.length === 0) {
    ui.notifications.error(
      `Could not find any items in folder "${VEHICLE_CRIT_FOLDER_NAME}".`
    );
    return;
  }

  const existingCrits = token.actor.items.filter((i) =>
    i.type.startsWith("critical")
  ).length;
  const existingMod = existingCrits * 10;

  const DialogClass = foundry.applications.api.DialogV2 ?? Dialog;

  if (foundry.applications.api.DialogV2) {
    await DialogClass.wait({
      window: { title: `Vehicle Critical Hit: ${token.name}` },
      content: `
        <p>Existing Critical Hits: <strong>${existingCrits}</strong> (+${existingMod})</p>
        <div class="form-group">
          <label for="manual-mod">Manual Modifier (Vicious +10 / Durable -10, etc.):</label>
          <div class="form-fields">
            <input type="number" id="manual-mod" name="manualMod" value="0" />
          </div>
        </div>
      `,
      buttons: [
        {
          action: "roll",
          label: "Roll Vehicle Crit",
          icon: "fa-solid fa-dice-d20",
          default: true,
          callback: async (_event, button) => {
            const input = button.form?.elements?.manualMod;
            const manualMod = parseInt(input?.value, 10) || 0;
            await executeVehicleCriticalRoll({
              token,
              folder,
              existingCrits,
              existingMod,
              manualMod
            });
          }
        },
        {
          action: "cancel",
          label: "Cancel",
          icon: "fa-solid fa-times"
        }
      ]
    });
    return;
  }

  new Dialog({
    title: `Vehicle Critical Hit: ${token.name}`,
    content: `
      <p>Existing Critical Hits: <strong>${existingCrits}</strong> (+${existingMod})</p>
      <div style="margin-bottom: 10px;">
        <label>Manual Modifier (Vicious +10 / Durable -10, etc.):</label>
        <input type="number" id="manual-mod" value="0" style="width: 100%; margin-top: 4px;" />
      </div>`,
    buttons: {
      roll: {
        icon: '<i class="fas fa-dice-d20"></i>',
        label: "Roll Vehicle Crit",
        callback: async (html) => {
          const manualMod = parseInt(html.find("#manual-mod").val(), 10) || 0;
          await executeVehicleCriticalRoll({
            token,
            folder,
            existingCrits,
            existingMod,
            manualMod
          });
        }
      },
      cancel: {
        icon: '<i class="fas fa-times"></i>',
        label: "Cancel"
      }
    },
    default: "roll"
  }).render(true);
}

async function executeVehicleCriticalRoll({
  token,
  folder,
  existingCrits,
  existingMod,
  manualMod
}) {
  const totalMod = existingMod + manualMod;
  const roll = await new Roll(`1d100 + ${totalMod}`).evaluate();
  const d100Value = roll.dice.at(0)?.total ?? 0;
  const total = roll.total;

  let matchedItem = null;
  let matchedRangeText = "";
  let highestItem = null;
  let highestMin = -1;

  for (const item of folder.contents) {
    const sys = item.system || {};
    const min = Number(
      sys.roll?.min ?? sys.range?.min ?? sys.min ?? sys.low ?? NaN
    );
    const max = Number(
      sys.roll?.max ?? sys.range?.max ?? sys.max ?? sys.high ?? NaN
    );

    if (!Number.isNaN(min)) {
      if (min > highestMin) {
        highestMin = min;
        highestItem = item;
      }
      if (!Number.isNaN(max)) {
        if (total >= min && total <= max) {
          matchedItem = item;
          matchedRangeText = `${min}–${max}`;
          break;
        }
      } else if (total >= min) {
        matchedItem = item;
        matchedRangeText = `${min}+`;
        break;
      }
    }
  }

  if (!matchedItem) {
    matchedItem = highestItem || folder.contents.at(-1);
    matchedRangeText = highestMin > -1 ? `${highestMin}+` : "";
  }

  const severity = matchedItem.system?.severity ?? 1;
  const metaParts = [matchedRangeText, `Severity: ${severity}`]
    .filter(Boolean)
    .join(" • ");
  const manualSign = manualMod >= 0 ? `+${manualMod}` : `${manualMod}`;
  const description = matchedItem.system?.description || "";

  await token.actor.createEmbeddedDocuments("Item", [matchedItem.toObject()]);

  const cardHtml = `
    <div class="gfoe-critical-chat-card">
      <header><i class="fa-solid fa-burst"></i> <strong>Critical Hit</strong></header>
      <div class="gfoe-critical-chat-target">${token.name} — Critical Hit</div>
      <div class="gfoe-critical-chat-roll">
        <span>D100 ${d100Value} ${manualSign} manual +${existingMod} existing = ${total}</span>
      </div>
      <div class="gfoe-critical-chat-result">
        <img src="${matchedItem.img}" alt="">
        <div>
          <strong>${matchedItem.name}</strong>
          <div class="gfoe-critical-chat-meta">${metaParts}</div>
        </div>
      </div>
      <div class="gfoe-critical-chat-description">${description}</div>
      <div class="gfoe-critical-chat-note">Existing Critical Hits before this roll: ${existingCrits}.</div>
    </div>`;

  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ token: token.document }),
    content: cardHtml,
    rolls: [roll]
  });
}

function injectVehicleCriticalButton() {
  Hooks.on("getSceneControlButtons", (controls) => {
    const tokenControl = controls?.tokens;
    if (!tokenControl?.tools) return;

    tokenControl.tools[VEHICLE_CRIT_TOOL_NAME] = {
      name: VEHICLE_CRIT_TOOL_NAME,
      title: "Vehicle Critical Hit",
      icon: "fa-solid fa-burst",
      button: true,
      onChange: () => {
        void rollVehicleCriticalHit();
      }
    };
  });
}


function registerItemActiveEffectsTab() {
  // 1. Ensure ALL transferred ActiveEffects & statuses apply cleanly after starwarsffg derived prep
  const origPrepareDerived = Actor.prototype.prepareDerivedData;
  Actor.prototype.prepareDerivedData = function () {
    origPrepareDerived.call(this);

    if (!this.statuses) this.statuses = new Set();

    for (const effect of this.allApplicableEffects()) {
      if (effect.disabled || effect.isSuppressed) continue;

      // Sync all status IDs from active effects onto actor.statuses
      for (const statusId of effect.statuses) {
        this.statuses.add(statusId);
      }

      // Re-apply transferred item effect changes so starwarsffg derived prep doesn't overwrite them
      if (effect.parent instanceof Item && effect.transfer) {
        for (const change of effect.changes) {
          if (!change.key) continue;
          effect.apply(this, change);
        }
      }
    }

    // Redraw active token status icons once after all effects are processed
    if (canvas?.ready) {
      for (const token of this.getActiveTokens(false, true)) {
        token.drawEffects();
      }
    }
  };


  // 2. Add a dynamic Status Condition picker onto Foundry's native ActiveEffectConfig sheet
  Hooks.on("renderActiveEffectConfig", (app, html) => {
    const effect = app.document;
    const root = html instanceof HTMLElement ? html : html.get(0);
    if (!effect || !root) return;

    // Only inject if Foundry's own sheet doesn't already render a statuses input
    if (root.querySelector('[name="statuses"]')) return;

    const detailsTab = root.querySelector('.tab[data-tab="details"]') || root.querySelector("form");
    if (!detailsTab) return;

    const currentStatuses = effect.statuses || new Set();
    const optionsHtml = CONFIG.statusEffects.map(s => {
      const label = s.name ? game.i18n.localize(s.name) : s.id;
      const selected = currentStatuses.has(s.id) ? "selected" : "";
      return `<option value="${s.id}" ${selected}>${label} (${s.id})</option>`;
    }).join("");

    const group = document.createElement("div");
    group.className = "form-group";
    group.innerHTML = `
      <label>Status Conditions (Ctrl/Cmd+Click for multiple)</label>
      <div class="form-fields">
        <select name="statuses" multiple style="height: 110px;">
          ${optionsHtml}
        </select>
      </div>
    `;
    detailsTab.appendChild(group);
  });

  // 3. Inject the generic Active Effects tab onto all starwarsffg Item sheets
  Hooks.on("renderItemSheetFFGV2", (app, html) => {
    const item = app.document;
    const root = html instanceof HTMLElement ? html : html.get(0);
    if (!item || !root) return;

    const nav = root.querySelector('nav.sheet-tabs[data-group="primary"]');
    const body = root.querySelector("section.sheet-body");
    if (!nav || !body) return;

    if (nav.querySelector('a.item[data-tab="effects"]')) return;

    const tabBtn = document.createElement("a");
    tabBtn.className = "item";
    tabBtn.dataset.tab = "effects";
    tabBtn.title = "Active Effects";
    tabBtn.innerHTML = `<i class="fas fa-bolt"></i>`;
    nav.appendChild(tabBtn);

    const effects = Array.from(item.effects);
    const rowsHtml = effects.map(ef => {
      const statusList = Array.from(ef.statuses || new Set()).join(", ");
      const badge = statusList ? ` [${statusList}]` : "";
      return `
      <li class="flexrow" data-effect-id="${ef.id}" style="align-items: center; padding: 4px 0; border-bottom: 1px solid rgba(0,0,0,0.15);">
        <img src="${ef.img || "icons/svg/aura.svg"}" style="width: 24px; height: 24px; flex: 0 0 24px; margin-right: 6px; border: none;" />
        <span style="flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${ef.name}${badge}">${ef.name}${badge}</span>
        <span style="flex: 0 0 58px; font-size: 11px; opacity: 0.8;">${ef.transfer ? "Transfer" : "Item Only"}</span>
        <div style="flex: 0 0 64px; text-align: right;">
          <a data-action="effect-toggle" title="Toggle Disabled" style="margin-right: 6px; opacity: ${ef.disabled ? "0.4" : "1"};"><i class="fas fa-power-off"></i></a>
          <a data-action="effect-edit" title="Edit Effect" style="margin-right: 6px;"><i class="fas fa-edit"></i></a>
          <a data-action="effect-delete" title="Delete Effect"><i class="fas fa-trash"></i></a>
        </div>
      </li>`;
    }).join("");

    const tabPanel = document.createElement("div");
    tabPanel.className = "tab effects";
    tabPanel.dataset.group = "primary";
    tabPanel.dataset.tab = "effects";
    tabPanel.innerHTML = `
      <div class="container" style="display: flex; align-items: center; margin-bottom: 6px;">
        <h3 style="margin: 0;">Active Effects</h3>
        <div style="margin-left: auto;">
          <a data-action="effect-create" title="Add Active Effect"><i class="fas fa-plus"></i> Add</a>
        </div>
      </div>
      <ol class="effects-list" style="list-style: none; padding: 0; margin: 0;">
        ${rowsHtml || `<li style="opacity: 0.6; font-style: italic;">No Active Effects</li>`}
      </ol>
    `;
    body.appendChild(tabPanel);

    if (app._tabs?.length) {
      app._tabs.forEach(t => t.bind(root));
    }

    tabPanel.querySelector('[data-action="effect-create"]')?.addEventListener("click", async (ev) => {
      ev.preventDefault();
      const created = await item.createEmbeddedDocuments("ActiveEffect", Array.of({
        name: item.name,
        img: item.img || "icons/svg/aura.svg",
        origin: item.uuid,
        transfer: true,
        disabled: false
      }));
      created.at(0)?.sheet?.render(true);
    });

    tabPanel.querySelectorAll('[data-action="effect-edit"]').forEach(btn => {
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        const id = ev.currentTarget.closest("[data-effect-id]")?.dataset.effectId;
        item.effects.get(id)?.sheet?.render(true);
      });
    });

    tabPanel.querySelectorAll('[data-action="effect-toggle"]').forEach(btn => {
      btn.addEventListener("click", async (ev) => {
        ev.preventDefault();
        const id = ev.currentTarget.closest("[data-effect-id]")?.dataset.effectId;
        const ef = item.effects.get(id);
        if (ef) await ef.update({ disabled: !ef.disabled });
      });
    });

    tabPanel.querySelectorAll('[data-action="effect-delete"]').forEach(btn => {
      btn.addEventListener("click", async (ev) => {
        ev.preventDefault();
        const id = ev.currentTarget.closest("[data-effect-id]")?.dataset.effectId;
        if (id) await item.deleteEmbeddedDocuments("ActiveEffect", Array.of(id));
      });
    });
  });
}


Hooks.on("preCreateScene", (scene, data, options, userId) => {
  const updates = {};

  // Enable Token Vision if not explicitly set in the creation data
  if (data.tokenVision === undefined) {
    updates.tokenVision = true;
  }

  if (game.release.generation >= 12) {
    // Global Illumination enabled
    if (foundry.utils.getProperty(data, "environment.globalLight.enabled") === undefined) {
      updates["environment.globalLight.enabled"] = true;
    }

    // Global Illumination Threshold (max darkness level before global light turns off)
    if (foundry.utils.getProperty(data, "environment.globalLight.darkness.max") === undefined) {
      updates["environment.globalLight.darkness.max"] = 0.85;
    }

    // Fog Explored Color
    if (foundry.utils.getProperty(data, "fog.colors.explored") === undefined) {
      updates["fog.colors.explored"] = "#333333";
    }
  } else {
    // V11 fallbacks
    if (data.globalLight === undefined) {
      updates.globalLight = true;
    }
    if (data.globalLightThreshold === undefined) {
      updates.globalLightThreshold = 0.85;
    }
    if (data.fogExplored === undefined) {
      updates.fogExplored = "#333333";
    }
  }

  scene.updateSource(updates);
});

Hooks.on("getSceneControlButtons", (controls) => {

  if (!game.user.isGM || !controls?.lighting?.tools) return;

  controls.lighting.tools.revealFog = {
    name: "revealFog",
    title: "Reveal Fog of War",
    icon: "fa-solid fa-eye",
    order: Object.keys(controls.lighting.tools).length + 1,
    button: true,
    visible: true,
    onChange: () => openRevealFogDialog()
  };
});




/**
 * Opens the GM dialog to choose target levels (if Multi-Level Fog is active)
 * and whether non-hidden tiles remain hidden under fog.
 */
async function openRevealFogDialog() {
  if (!game.user.isGM) {
    return ui.notifications.warn("Only the GM can reveal Fog of War.");
  }
  if (!canvas?.ready || !canvas.scene) {
    return ui.notifications.warn("No active canvas scene.");
  }

  const { sceneLevels, levelsWithFog, currentLevelIndex, elevation } = getSceneFogContext(canvas.scene);
  const hasLevels = sceneLevels.length > 0;
  const hasMultiLevelFog = levelsWithFog.some((entry) => Boolean(entry.fogScene));

  let levelsHtml = "";
  if (hasLevels && hasMultiLevelFog) {
    const rows = levelsWithFog
      .map((entry, idx) => {
        const checked = idx === currentLevelIndex ? "checked" : "";
        const disabled = entry.fogScene ? "" : "disabled";
        const missingTag = entry.fogScene
          ? ""
          : ` <span style="opacity:0.65;">(no backing scene: ${foundry.utils.escapeHTML(entry.backingName)})</span>`;
        const labelText = entry.label
          ? `${foundry.utils.escapeHTML(entry.label)} [${entry.min} to ${entry.max}]`
          : `[${entry.min} to ${entry.max}]`;

        return `
          <label style="display:flex; align-items:center; gap:0.5rem; margin:0.25rem 0;">
            <input type="checkbox" name="levelIndices" value="${idx}" ${checked} ${disabled} />
            <span>${labelText}${missingTag}</span>
          </label>
        `;
      })
      .join("");

    levelsHtml = `
      <fieldset style="margin-bottom:0.75rem; padding:0.5rem 0.75rem;">
        <legend>Levels to Reveal (Current Elevation: ${elevation})</legend>
        ${rows}
      </fieldset>
    `;
  } else if (hasLevels && !hasMultiLevelFog) {
    levelsHtml = `
      <p style="margin-bottom:0.75rem; opacity:0.85;">
        Levels are defined on this scene, but no Multi-Level Fog backing scenes were found. Fog will be cleared on <strong>${foundry.utils.escapeHTML(canvas.scene.name)}</strong>.
      </p>
    `;
  } else {
    levelsHtml = `
      <p style="margin-bottom:0.75rem; opacity:0.85;">
        No Levels are configured on this scene. Fog will be cleared across <strong>${foundry.utils.escapeHTML(canvas.scene.name)}</strong>.
      </p>
    `;
  }

  const content = `
    <div class="reveal-fog-dialog">
      ${levelsHtml}
      <label style="display:flex; align-items:center; gap:0.5rem; margin-top:0.5rem;">
        <input type="checkbox" name="maskTiles" checked />
        <span>Keep non-hidden tiles covered by fog</span>
      </label>
    </div>
  `;

  const { DialogV2 } = foundry.applications.api;
  const result = await DialogV2.wait({
    window: { title: "Reveal Fog of War" },
    content,
    buttons: [
      {
        action: "confirm",
        label: "Reveal Fog",
        icon: "fa-solid fa-eye",
        default: true,
        callback: (_event, button) => {
          const form = button.form;
          const selectedIndices = Array.from(
            form.querySelectorAll('input[name="levelIndices"]:checked:not(:disabled)')
          ).map((el) => Number(el.value));
          const maskTiles = Boolean(form.querySelector('input[name="maskTiles"]')?.checked);
          return { selectedIndices, maskTiles };
        }
      },
      {
        action: "cancel",
        label: "Cancel",
        icon: "fa-solid fa-xmark"
      }
    ],
    rejectClose: false
  });

  if (!result || result === "cancel") return;

  await revealFogOfWar({
    maskTiles: result.maskTiles,
    levelIndices: result.selectedIndices
  });
}

/**
 * Helper function that reveals FoW on the active scene or selected Multi-Level Fog scenes.
 * @param {object} [options]
 * @param {boolean} [options.maskTiles=true] - Whether to mask non-hidden tiles in black (unexplored).
 * @param {number[]} [options.levelIndices] - Indices from `levels.sceneLevels` when Multi-Level Fog is active.
 */
async function revealFogOfWar({ maskTiles = true, levelIndices = null } = {}) {
  if (!game.user.isGM) {
    return ui.notifications.warn("Only the GM can reveal Fog of War.");
  }
  if (!canvas?.ready || !canvas.scene) {
    return ui.notifications.warn("No active canvas scene.");
  }

  try {
    const context = getSceneFogContext(canvas.scene);
    const hasLevels = context.sceneLevels.length > 0;
    const hasMultiLevelFog = context.levelsWithFog.some((entry) => Boolean(entry.fogScene));

    // Case 1: Multi-Level Fog backing scenes exist
    if (hasLevels && hasMultiLevelFog) {
      const targetIndices = Array.isArray(levelIndices)
        ? levelIndices
        : context.currentLevelIndex >= 0
          ? [context.currentLevelIndex]
          : [];

      const targets = targetIndices
        .map((idx) => context.levelsWithFog[idx])
        .filter((entry) => entry && entry.fogScene);

      if (targets.length === 0) {
        return ui.notifications.warn("No valid Multi-Level Fog levels selected.");
      }

      for (const entry of targets) {
        const tiles = maskTiles
          ? canvas.tiles.placeables.filter((tile) => {
              if (tile.document.hidden) return false;
              const tileElev = Number(tile.document.elevation ?? 0);
              return tileElev >= entry.min && tileElev <= entry.max;
            })
          : [];

        const { dataUrl, maskedCount } = await buildFogDataUrl(tiles, { maskTiles });
        await applyFogToScene(entry.fogScene, dataUrl);

        ui.notifications.info(
          `Revealed FoW for "${entry.label || `${entry.min}-${entry.max}`}" (${entry.backingName}), masked ${maskedCount}/${tiles.length} tile(s).`
        );
      }
    } else {
      // Case 2 & 3: No Levels defined, OR Levels defined without Multi-Level Fog backing scenes
      const tiles = maskTiles
        ? canvas.tiles.placeables.filter((tile) => !tile.document.hidden)
        : [];

      const { dataUrl, maskedCount } = await buildFogDataUrl(tiles, { maskTiles });
      await applyFogToScene(canvas.scene, dataUrl);

      ui.notifications.info(
        `Revealed FoW on "${canvas.scene.name}", masked ${maskedCount}/${tiles.length} tile(s).`
      );
    }

    if (typeof canvas.fog?.load === "function") {
      await canvas.fog.load();
    }
    if (typeof canvas.fog?.commit === "function") {
      await canvas.fog.commit();
    }
    canvas.perception.update({ refreshVision: true, refreshLighting: true });
  } catch (err) {
    console.error(`[${MODULE_ID}] Reveal FoW failed:`, err);
    ui.notifications.error(`Reveal FoW error: ${err.message}`);
  }
}

function getSceneFogContext(scene) {
  const rawLevels = scene.getFlag("levels", "sceneLevels");
  const sceneLevels = Array.isArray(rawLevels) ? rawLevels : [];

  const token = canvas.tokens?.controlled?.[0];
  const elevation = token
    ? Number(token.document.elevation ?? 0)
    : Number(scene.getFlag("levels", "backgroundElevation") ?? 0);

  let currentLevelIndex = -1;
  const levelsWithFog = sceneLevels.map((lvl, idx) => {
    const [minStr, maxStr, label] = lvl;
    const min = Number(minStr);
    const max = Number(maxStr);
    if (currentLevelIndex === -1 && elevation >= min && elevation <= max) {
      currentLevelIndex = idx;
    }
    const backingName = `${scene.name}[${minStr}-${maxStr}]`;
    const fogScene = game.scenes.getName(backingName) ?? null;
    return { idx, min, max, label, backingName, fogScene };
  });

  return { sceneLevels, levelsWithFog, currentLevelIndex, elevation };
}

async function loadDrawable(tile) {
  const doc = tile.document;
  const tex = tile?.mesh?.texture ?? tile?.texture;
  const pixiSource = tex?.source?.resource ?? tex?.baseTexture?.resource?.source;

  if (pixiSource instanceof HTMLImageElement && pixiSource.complete && pixiSource.naturalWidth > 0) {
    return pixiSource;
  }
  if (pixiSource instanceof HTMLCanvasElement && pixiSource.width > 0 && pixiSource.height > 0) {
    return pixiSource;
  }

  const src = doc.texture?.src;
  if (!src) return null;

  return await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function buildFogDataUrl(tiles, { maskTiles }) {
  const dims = canvas.dimensions;
  const rect = dims.sceneRect ?? dims.rect ?? { x: 0, y: 0, width: dims.width, height: dims.height };
  const texWidth = Math.max(1, Math.round(rect.width * FOG_SCALE));
  const texHeight = Math.max(1, Math.round(rect.height * FOG_SCALE));

  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = texWidth;
  maskCanvas.height = texHeight;
  const mctx = maskCanvas.getContext("2d");
  mctx.fillStyle = "#ffffff";
  mctx.fillRect(0, 0, texWidth, texHeight);

  let maskedCount = 0;
  if (maskTiles) {
    for (const tile of tiles) {
      const doc = tile.document;
      const drawable = await loadDrawable(tile);
      if (!drawable) continue;

      const tx = ((doc.x - rect.x) / rect.width) * texWidth;
      const ty = ((doc.y - rect.y) / rect.height) * texHeight;
      const tw = Math.max(1, Math.round((doc.width / rect.width) * texWidth));
      const th = Math.max(1, Math.round((doc.height / rect.height) * texHeight));

      const tCanvas = document.createElement("canvas");
      tCanvas.width = tw;
      tCanvas.height = th;
      const tctx = tCanvas.getContext("2d");

      const angleRad = ((doc.rotation ?? 0) * Math.PI) / 180;
      const sx = Number(doc.texture?.scaleX ?? 1) || 1;
      const sy = Number(doc.texture?.scaleY ?? 1) || 1;

      tctx.save();
      tctx.translate(tw / 2, th / 2);
      if (angleRad !== 0) tctx.rotate(angleRad);
      tctx.scale(sx, sy);
      tctx.drawImage(drawable, -tw / 2, -th / 2, tw, th);
      tctx.restore();

      if (typeof ALPHA_THRESHOLD === "number") {
        const imgData = tctx.getImageData(0, 0, tw, th);
        const data = imgData.data;
        const cutoff = Math.round(ALPHA_THRESHOLD * 255);
        for (let i = 3; i < data.length; i += 4) {
          data[i] = data[i] >= cutoff ? 255 : 0;
        }
        tctx.putImageData(imgData, 0, 0);
      }

      tctx.globalCompositeOperation = "source-in";
      tctx.fillStyle = "#000000";
      tctx.fillRect(0, 0, tw, th);

      mctx.drawImage(tCanvas, tx, ty);
      maskedCount++;
    }
  }

  return {
    dataUrl: maskCanvas.toDataURL("image/png"),
    maskedCount,
    maskCanvas,
    texWidth,
    texHeight
  };
}

async function applyFogToScene(targetScene, exploredDataUrl) {
  const users = game.users.filter((u) => !u.isGM || u.id === game.user.id);
  const fogCollection = game.collections.get("FogExploration");

  for (const user of users) {
    const existing = fogCollection?.find(
      (f) => (f.scene?.id ?? f.scene) === targetScene.id && (f.user?.id ?? f.user) === user.id
    );

    if (PRESERVE_EXISTING_UNDER_TILES && existing?.explored) {
      const prevImg = await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = existing.explored;
      });
      if (prevImg) {
        const combCanvas = document.createElement("canvas");
        combCanvas.width = prevImg.width;
        combCanvas.height = prevImg.height;
        const cctx = combCanvas.getContext("2d");
        cctx.drawImage(prevImg, 0, 0);
        cctx.globalCompositeOperation = "lighten";
        const newImg = await new Promise((resolve) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = exploredDataUrl;
        });
        if (newImg) cctx.drawImage(newImg, 0, 0, combCanvas.width, combCanvas.height);
        await existing.update({ explored: combCanvas.toDataURL("image/png"), timestamp: Date.now() });
        continue;
      }
    }

    if (existing) {
      await existing.update({ explored: exploredDataUrl, timestamp: Date.now() });
    } else {
      await FogExploration.create({
        scene: targetScene.id,
        user: user.id,
        explored: exploredDataUrl,
        timestamp: Date.now()
      });
    }
  }
}

function forceLevelsCoverUpdate(token) {
	if (!token)
		return;
	const targetToken = game.user.targets.first();
	let sourceToken = token;
	if (sourceToken.center === undefined)
		sourceToken = sourceToken.object;
	if (!sourceToken || !targetToken || sourceToken.x === undefined || targetToken.x === undefined) {
		return;
	}
	if (targetToken)	{
		const coverData = AutoCover.calculateCover(sourceToken, targetToken);
		const coverLevel = coverData[0];
		if (coverLevel !== false) {
			AutoCover.displayChat(targetToken, sourceToken, coverLevel, coverData[1]);
		} else {
			AutoCover.clearActiveEffects(sourceToken);
		}
	}
}

async function removeHalfCoverEffect(user) {
	if (typeof AutoCover === "undefined" || typeof AutoCover.clearActiveEffects !== "function") return;
	const sourceToken = user.character?.getActiveTokens()[0] || canvas.tokens.controlled[0];
	if (!sourceToken) return;
	AutoCover.clearActiveEffects(sourceToken);
}

Hooks.on("moveToken", (token, destination, animate, response) => {
	if (!token?.isOwner) return;
	
    // Safely verify if the AutoCover module is active and the function is defined
    const isAutoCoverActive = game.modules.get("levelsautocover")?.active;

    if (isAutoCoverActive && token.actor.isOwner && game.combats.active) {
        // A small delay so data are fully synced before calculation
        setTimeout(() => {
            forceLevelsCoverUpdate(token);
        }, 50); 
    }
});

Hooks.on('targetToken', (user, token, targeted) => {
	if (! user.isSelf ) return;
	if (!targeted && user.targets.size === 0) {
		removeHalfCoverEffect(user);
		return;
	}
	if (AutoCover) {
		const controlledToken = canvas.tokens.controlled[0];
		forceLevelsCoverUpdate(controlledToken);
	}
});


function getSwarmDimensions(qty, baseSize = 1) {
  if (qty <= 1) return baseSize;
  const scaled = 1 + 0.3 * (qty - 1);
  return Math.max(baseSize, Number(scaled.toFixed(2)));
}

async function syncMinionSwarm(tokenDoc) {
  const actor = tokenDoc?.actor;
  if (!actor || actor.type !== "minion") return;

  const qty = Number(actor.system?.quantity?.value ?? 1);
  const shouldSwarm = qty > 1;
  const targetSize = Math.max(1, qty);

  const modKey = game.modules.get("swarms")?.active ? "swarms" : "swarm";
  const modFlags = tokenDoc.flags?.[modKey] ?? {};

  const sceneScale = parseFloat(tokenDoc.parent?.getFlag("scenetokenresizer", "tokenScale") ?? 1);
  const resizerBaseWidth = Number(tokenDoc.flags?.scenetokenresizer?.baseWidth);
  const unscaledCurrentWidth = sceneScale > 0
    ? Number((Number(tokenDoc.width ?? 1) / sceneScale).toFixed(2))
    : Number(tokenDoc.width ?? 1);

  const baseSize = Number.isFinite(resizerBaseWidth) && resizerBaseWidth > 0
    ? resizerBaseWidth
    : (unscaledCurrentWidth || 1);

  const dim = shouldSwarm ? getSwarmDimensions(qty, baseSize) : baseSize;

  const targetAnim =
    modFlags.animation && modFlags.animation !== "circular"
      ? modFlags.animation
      : "formation";

  const expectedScaledDim = Math.max(0.25, Number((dim * sceneScale).toFixed(2)));
  const flagsMatch =
    Boolean(modFlags.isSwarm) === shouldSwarm &&
    Number(modFlags.swarmSize ?? 1) === targetSize &&
    (!shouldSwarm || modFlags.animation === targetAnim);
  const sizeMatches = Math.abs(Number(tokenDoc.width) - expectedScaledDim) < 0.02;

  if (flagsMatch && sizeMatches) return;

  // 1. Update Swarm flags (and Wall-Height lock) first
  if (!flagsMatch) {
    const flagUpdates = {
      [`flags.${modKey}.isSwarm`]: shouldSwarm,
      [`flags.${modKey}.swarmSize`]: targetSize,
      [`flags.${modKey}.swarmSpeed`]: modFlags.swarmSpeed ?? 1,
      [`flags.${modKey}.animation`]: targetAnim
    };

    if (game.modules.get("wall-height")?.active) {
      const existingWallHeight = Number(tokenDoc.flags?.["wall-height"]?.tokenHeight);
      if (!Number.isFinite(existingWallHeight) || existingWallHeight <= 0) {
        const losHeight = tokenDoc.object?.losHeight !== undefined
          ? Math.max(1, tokenDoc.object.losHeight - (tokenDoc.elevation ?? 0))
          : (canvas?.scene?.grid?.distance ?? 2);
        flagUpdates["flags.wall-height.tokenHeight"] = losHeight;
      }
    }

    await tokenDoc.update(flagUpdates);
  }

  // 2. Update grid dimensions directly with scaled value and bypass scenetokenresizer diff mutation
  if (!sizeMatches) {
    await tokenDoc.update(
      { width: expectedScaledDim, height: expectedScaledDim },
      { scenetokenresizer: true }
    );
  }

  const token = tokenDoc.object;
  if (token && !token.destroyed && typeof token.refresh === "function") {
    token.refresh();
  }
}

Hooks.on("createToken", (tokenDoc, options, userId) => {
  if (game.user.id !== userId) return;
  syncMinionSwarm(tokenDoc);
});

Hooks.on("updateActor", (actor, diff, options, userId) => {
  if (game.user.id !== userId) return;
  if (actor.type !== "minion") return;

  const tokens = actor.isToken
    ? [actor.token ?? actor.parent]
    : actor.getActiveTokens(false, true);

  setTimeout(() => {
    for (const tokenDoc of tokens) {
      if (tokenDoc) syncMinionSwarm(tokenDoc);
    }
  }, 0);
});

Hooks.on("updateToken", (tokenDoc, changes, options, userId) => {
  if (game.user.id !== userId) return;

  if (changes.delta || changes.actorData) {
    setTimeout(() => syncMinionSwarm(tokenDoc), 0);
  }

  const isSettingTrue = foundry.utils.getProperty(changes, "flags.levelsautocover.ducking") === true;
  const isSettingFalse = foundry.utils.getProperty(changes, "flags.levelsautocover.ducking") === false;
  const isUnsetting =
    foundry.utils.hasProperty(changes, "flags.levelsautocover.-=ducking") ||
    foundry.utils.hasProperty(changes, "flags.-=levelsautocover");

  if (!isSettingTrue && !isSettingFalse && !isUnsetting) return;

  const isDucking = isSettingTrue;
  const name = tokenDoc.name || tokenDoc.actor?.name || "Token";
  const content = isDucking
    ? `<strong>${name}</strong> ducks down for cover.`
    : `<strong>${name}</strong> stands back up.`;

  ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ token: tokenDoc }),
    content
  });
});

Hooks.on("preCreateActor", (actorDocument, data, options, userId) => {
  if (game.user.id !== userId) return;

  actorDocument.updateSource({
    "prototypeToken.sight.enabled": true
  });
 

});

Hooks.on("renderActorDirectory", (app, html) => {
  // Prevent duplicate buttons if the directory re-renders
  if (html.querySelector(".sw-adversaries-btn")) return;

  const headerActions = html.querySelector(".header-actions");
  if (!headerActions) return;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "sw-adversaries-btn";
  button.innerHTML = `<i class="fas fa-book-atlas"></i> Adversaries`;

  button.addEventListener("click", (event) => {
    event.preventDefault();

    // Find the compendium by its visible label (or replace with exact pack ID like "world.star-wars-adversaries")
    const pack = game.packs.find(p => p.metadata.label === "Star Wars Adversaries");
    if (!pack) {
      ui.notifications.warn('Compendium "Star Wars Adversaries" not found.');
      return;
    }

    pack.render(true);
  });

  headerActions.appendChild(button);
});

Hooks.on("renderItemDirectory", (app, html) => {
  const headerActions = html.querySelector(".header-actions");
  if (!headerActions) return;

  const compendiumButtons = [
    {
      label: "Weapons",
      icon: "fa-book-atlas",
      className: "sw-weapons-btn",
      packName: "Weapons",
      missingMessage: 'Compendium "Weapons" not found.'
    },
    {
      label: "Gear",
      icon: "fa-backpack",
      className: "sw-gear-btn",
      packName: "Gear",
      missingMessage: 'Compendium "Gear" not found.'
    },
    {
      label: "Armor",
      icon: "fa-shield-halved",
      className: "sw-armor-btn",
      packName: "Armor",
      missingMessage: 'Compendium "Armor" not found.'
    },
    {
      label: "Weapon attachments",
      icon: "fa-book-atlas",
      className: "sw-weaponattach-btn",
      packName: "WeaponAttachments",
      missingMessage: 'Compendium "WeaponAttachments" not found.'
    },
    {
      label: "Armor attachments",
      icon: "fa-shield-halved",
      className: "sw-armorattach-btn",
      packName: "ArmorAttachments",
      missingMessage: 'Compendium "ArmorAttachments" not found.'
    },
    {
      label: "Generic attachments",
      icon: "fa-book-atlas",
      className: "sw-genericattach-btn",
      packName: "GenericAttachments",
      missingMessage: 'Compendium "GenericAttachments" not found.'
    }
	
	

  ];

  for (const cfg of compendiumButtons) {
    // Prevent duplicate buttons if the directory re-renders
    if (headerActions.querySelector(`.${cfg.className}`)) continue;

    const button = document.createElement("button");
    button.type = "button";
    button.className = cfg.className;
    button.innerHTML = `<i class="fas ${cfg.icon}"></i> ${cfg.label}`;

    button.addEventListener("click", (event) => {
      event.preventDefault();

      // Find the compendium by its visible label (or use game.packs.get("package.pack-name"))
      const pack = game.packs.find(p => p.metadata.label === cfg.packName);
      if (!pack) {
        ui.notifications.warn(cfg.missingMessage);
        return;
      }

      pack.render(true);
    });

    headerActions.appendChild(button);
  }
});

const ME_HOVER_OVERLAY_ID = "me-hover-preview-overlay";
const ME_HOVER_PREVIEW_SIZE = 480;

function ensureMassEditHoverOverlay() {
  let el = document.getElementById(ME_HOVER_OVERLAY_ID);
  if (el) return el;

  el = document.createElement("div");
  el.id = ME_HOVER_OVERLAY_ID;
  Object.assign(el.style, {
    position: "fixed",
    zIndex: "100000",
    pointerEvents: "none",
    display: "none",
    padding: "10px",
    borderRadius: "6px",
    background: "rgba(18, 18, 22, 0.96)",
    border: "1px solid rgba(255, 255, 255, 0.22)",
    boxShadow: "0 12px 32px rgba(0, 0, 0, 0.75)",
    maxWidth: `${ME_HOVER_PREVIEW_SIZE + 20}px`
  });

  const img = document.createElement("img");
  img.style.display = "block";
  img.style.maxWidth = `${ME_HOVER_PREVIEW_SIZE}px`;
  img.style.maxHeight = `${ME_HOVER_PREVIEW_SIZE}px`;
  img.style.objectFit = "contain";

  const caption = document.createElement("div");
  caption.className = "me-hover-caption";
  Object.assign(caption.style, {
    marginTop: "6px",
    fontSize: "13px",
    lineHeight: "1.3",
    color: "#eee",
    wordBreak: "break-all"
  });

  el.append(img, caption);
  document.body.appendChild(el);
  return el;
}

function positionMassEditHoverOverlay(el, e) {
  const pad = 18;
  const rect = el.getBoundingClientRect();
  let left = e.clientX + pad;
  let top = e.clientY + pad;

  if (left + rect.width > window.innerWidth - 10) {
    left = Math.max(10, e.clientX - rect.width - pad);
  }
  if (top + rect.height > window.innerHeight - 10) {
    top = Math.max(10, e.clientY - rect.height - pad);
  }

  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}

function hideMassEditHoverOverlay() {
  const overlay = document.getElementById(ME_HOVER_OVERLAY_ID);
  if (overlay) overlay.style.display = "none";
}

function onMassEditItemMouseOver(e) {
  const item = e.target.closest?.(".preset-browser li.item");
  if (!item) return;

  const thumb = item.querySelector("img.thumbnail");
  const src = thumb?.currentSrc || thumb?.getAttribute("src");
  if (!src) return;

  const labelText =
    item.querySelector(".item-name label")?.textContent?.trim() ||
    item.getAttribute("name") ||
    src;

  const overlay = ensureMassEditHoverOverlay();
  const img = overlay.querySelector("img");
  const caption = overlay.querySelector(".me-hover-caption");

  if (img.getAttribute("src") !== src) {
    img.setAttribute("src", src);
  }
  if (caption) caption.textContent = labelText;

  overlay.style.display = "block";
  positionMassEditHoverOverlay(overlay, e);
}

function onMassEditItemMouseMove(e) {
  const overlay = document.getElementById(ME_HOVER_OVERLAY_ID);
  if (!overlay || overlay.style.display === "none") return;
  if (!e.target.closest?.(".preset-browser li.item")) {
    hideMassEditHoverOverlay();
    return;
  }
  positionMassEditHoverOverlay(overlay, e);
}

function onMassEditItemMouseOut(e) {
  const item = e.target.closest?.(".preset-browser li.item");
  if (!item) return;
  const related = e.relatedTarget?.closest?.(".preset-browser li.item");
  if (item === related) return;
  hideMassEditHoverOverlay();
}

function registerMassEditHoverPreview() {
  document.addEventListener("mouseover", onMassEditItemMouseOver, true);
  document.addEventListener("mousemove", onMassEditItemMouseMove, true);
  document.addEventListener("mouseout", onMassEditItemMouseOut, true);
}

const GENESYS_MODULE_ID = "genesys-ffg-options-enhancer";
const RANGE_OVERLAY_SETTING_KEY = "rangeShowOverlay";
const FULL_GENESYS_RANGE_OVERLAY_KEY = `${GENESYS_MODULE_ID}.${RANGE_OVERLAY_SETTING_KEY}`;

async function setGenesysRangeOverlayVisibility(visible) {
  if (!game.settings?.settings?.has(FULL_GENESYS_RANGE_OVERLAY_KEY)) return;
  const next = Boolean(visible);
  if (Boolean(game.settings.get(GENESYS_MODULE_ID, RANGE_OVERLAY_SETTING_KEY)) !== next) {
    await game.settings.set(GENESYS_MODULE_ID, RANGE_OVERLAY_SETTING_KEY, next);
  }
  canvas.tokens?.placeables.forEach((t) => t.refresh?.());
}

// Default to off once the world and settings are ready
Hooks.once("ready", async () => {
  registerMassEditHoverPreview();
  await setGenesysRangeOverlayVisibility(false);
  if (game.user.isGM) {
    await promptAndApplyOptimalSettings({ force: false });
  } else {
    await applyPlayerLoginDefaults();
  }
});

// Reset after the target module's createToken hook forces rangeShowOverlay back on
Hooks.on("createToken", () => {
  if (!game.settings?.settings?.has(FULL_GENESYS_RANGE_OVERLAY_KEY)) return;
  setTimeout(() => {
    setGenesysRangeOverlayVisibility(false);
  }, 0);
});

Hooks.on("renderTokenHUD", (hud, html) => {
  if (!game.settings?.settings?.has(FULL_GENESYS_RANGE_OVERLAY_KEY)) return;

  // Support both raw HTMLElement (v13 ApplicationV2) and jQuery fallback if wrapped
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;

  const col = root.querySelector(".col.right") ?? root.querySelector(".right");
  if (!col || col.querySelector("[data-action='toggle-genesys-range-overlay']")) return;

  const isEnabled = Boolean(game.settings.get(GENESYS_MODULE_ID, RANGE_OVERLAY_SETTING_KEY));

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = `control-icon${isEnabled ? " active" : ""}`;
  btn.dataset.action = "toggle-genesys-range-overlay";
  btn.title = `Genesys Range Bands: ${isEnabled ? "Shown" : "Hidden"} (Click to toggle)`;
  btn.setAttribute("aria-pressed", String(isEnabled));
  btn.innerHTML = `<i class="fas fa-bullseye"></i>`;

  btn.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();

    const nextState = !Boolean(game.settings.get(GENESYS_MODULE_ID, RANGE_OVERLAY_SETTING_KEY));
    await setGenesysRangeOverlayVisibility(nextState);

    btn.classList.toggle("active", nextState);
    btn.setAttribute("aria-pressed", String(nextState));
    btn.title = `Genesys Range Bands: ${nextState ? "Shown" : "Hidden"} (Click to toggle)`;
  });

  col.append(btn);
});

function injectMacroPlayButtons(app, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;

  // Ensure the hook only targets the Macros tab if called from renderSidebarTab
  const macroTab = root.matches?.("#macros, .macros-sidebar")
    ? root
    : root.querySelector?.("#macros, .macros-sidebar");
  if (!macroTab) return;

  const entries = macroTab.querySelectorAll("li.directory-item.entry.document.macro[data-entry-id]");

  for (const li of entries) {
    if (li.querySelector(".macro-quick-play")) continue;

    const macroId = li.dataset.entryId;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "macro-quick-play icon fa-solid fa-play";
    btn.title = "Execute Macro";
    btn.setAttribute("aria-label", "Execute Macro");

    // Stop propagation so clicking Play doesn't trigger row/folder/drag side effects
    btn.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();

      const macro = game.macros?.get(macroId);
      if (!macro) {
        ui.notifications?.warn(`Macro not found: ${macroId}`);
        return;
      }

      if (!macro.canExecute) {
        ui.notifications?.warn(`You do not have permission to execute "${macro.name}".`);
        return;
      }

      await macro.execute();
    });

    li.appendChild(btn);
  }
}

Hooks.on("renderMacroDirectory", injectMacroPlayButtons);
Hooks.on("renderSidebarTab", injectMacroPlayButtons);

const RANGE_SCALE_PERCENT_KEY = "genesysRangeScalePercent";

// Base grid radii for Star Wars FFG / Genesys range bands
const GFOE_BASE_BANDS = Object.freeze({
  Engaged: 1,
  Short: 6,
  Medium: 24,
  Long: 60,
  Extreme: 120
});

function registerGenesysRangeScaleSetting() {
  if (game.settings?.settings?.has(`${MODULE_ID}.${RANGE_SCALE_PERCENT_KEY}`)) return;

  game.settings.register(MODULE_ID, RANGE_SCALE_PERCENT_KEY, {
    name: "Genesys Range Band Scale (%)",
    hint: "Scales the Genesys range band radii (Engaged 1, Short 6, Medium 24, Long 60, Extreme 120) by this percentage. 100% = default.",
    scope: "world",
    config: true,
    type: Number,
    range: {
      min: 25,
      max: 400,
      step: 5
    },
    default: 85,
    onChange: async (value) => {
      await applyGenesysRangeScalePercent(value);
    }
  });
}

async function applyGenesysRangeScalePercent(percent = 100) {
  if (!game.user?.isGM) return;

  const pct = Number(percent);
  const factor = Number.isFinite(pct) && pct > 0 ? pct / 100 : 1;
  let previous = 0;

  for (const [band, baseVal] of Object.entries(GFOE_BASE_BANDS)) {
    const key = `rangeBand${band}`;
    if (!game.settings?.settings?.has(`${GENESYS_MODULE_ID}.${key}`)) continue;

    // Round to 2 decimals and keep strictly increasing within [0.1, 500]
    let scaled = Math.round(baseVal * factor * 100) / 100;
    scaled = Math.max(0.1, Math.min(500, scaled));
    if (scaled <= previous) {
      scaled = Math.min(500, Math.round((previous + 0.05) * 100) / 100);
    }
    previous = scaled;

    if (Number(game.settings.get(GENESYS_MODULE_ID, key)) !== scaled) {
      await game.settings.set(GENESYS_MODULE_ID, key, scaled);
    }
  }

  canvas.tokens?.placeables.forEach((t) => t.refresh?.());
}


const GM_OPTIMAL_SETTINGS = [
  // SW FFG Core
  { module: "starwarsffg", key: "ApplyRemoveSetbackMods", value: true, label: "SW FFG: Apply 'Remove setback' mods" },

  // Levels Auto Cover
  { module: "levelsautocover", key: "onlyOwnedNames", value: false, label: "Levels Auto Cover: Only show token names for player owned tokens" },
  { module: "levelsautocover", key: "coverRestriction", value: 12, label: "Levels Auto Cover: Cover restriction (Precision 12)" },
  { module: "levelsautocover", key: "ignoreFriendly", value: false, label: "Levels Auto Cover: Ignore friendly" },
  { module: "levelsautocover", key: "tokenhppath", value: "system.stats.wounds.max", label: "Levels Auto Cover: Data path to token HP" },
  { module: "levelsautocover", key: "activeEffectDefinition", value: "25,Half Cover|50,Half Cover", label: "Levels Auto Cover: Cover definition" },

  // Genesys FFG Options Enhancer
  { module: "genesys-ffg-options-enhancer", key: "rangeEnabled", value: true, label: "Genesys FFG Enhancer: Enable Range bands overlay" },
  { module: "genesys-ffg-options-enhancer", key: "rangeSmartEnabled", value: true, label: "Genesys FFG Enhancer: Smart target distances & attack" },
  { module: "genesys-ffg-options-enhancer", key: "rangeFillOpacity", value: 0.05, label: "Genesys FFG Enhancer: Fill opacity (0.05)" },
  { module: "genesys-ffg-options-enhancer", key: "rangeShowFar", value: true, label: "Genesys FFG Enhancer: Show long & extreme" },
  { module: "genesys-ffg-options-enhancer", key: "rangeSmartTargetLine", value: true, label: "Genesys FFG Enhancer: Line to Target" }
];

const PLAYER_DEFAULT_SETTINGS = [
  { module: "always-centred", key: "autozoom", value: false },
  { module: "always-centred", key: "mode", value: "selectedtoken" }
];

function isSettingAvailable(moduleId, key) {
  const mod = game.modules.get(moduleId);
  return Boolean(mod?.active && game.settings.settings.has(`${moduleId}.${key}`));
}

function valuesMatch(currentVal, targetVal) {
  if (typeof targetVal === "number" && typeof currentVal === "string" && currentVal.trim() !== "") {
    return Number(currentVal) === targetVal;
  }
  return currentVal === targetVal;
}

function getMismatchedGmSettings() {
  const mismatches = [];
  for (const entry of GM_OPTIMAL_SETTINGS) {
    if (!isSettingAvailable(entry.module, entry.key)) continue;
    const current = game.settings.get(entry.module, entry.key);
    if (!valuesMatch(current, entry.value)) {
      mismatches.push({ ...entry, current });
    }
  }
  return mismatches;
}

async function applyGmOptimalSettings(mismatches) {
  let updated = 0;
  for (const entry of mismatches) {
    if (!isSettingAvailable(entry.module, entry.key)) continue;
    await game.settings.set(entry.module, entry.key, entry.value);
    updated++;
  }
  ui.notifications.info(`${MODULE_ID}: Applied ${updated} optimal setting(s).`);
}

async function promptAndApplyOptimalSettings({ force = false } = {}) {
  if (!game.user.isGM) return;

  const alreadyAnswered = game.settings.get(MODULE_ID, "gmPromptAnswered");
  if (!force && alreadyAnswered) return;

  const mismatches = getMismatchedGmSettings();
  if (!mismatches.length) {
    if (!alreadyAnswered) {
      await game.settings.set(MODULE_ID, "gmPromptAnswered", true);
    }
    if (force) {
      ui.notifications.info(`${MODULE_ID}: All available module settings already match optimal values.`);
    }
    return;
  }

  const listItems = mismatches
    .map(m => `<li><strong>${m.label}</strong>: <code>${String(m.current)}</code> &rarr; <code>${String(m.value)}</code></li>`)
    .join("");

  const content = `
    <p>Do you want to apply the optimal settings for <strong>${MODULE_ID}</strong>?</p>
    <ul>${listItems}</ul>
  `;

  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: "Brian Helpers - Optimal Settings" },
    content,
    rejectClose: false,
    buttons: [
      {
        action: "yes",
        label: "Yes, Apply",
        icon: "fa-solid fa-check",
        callback: () => "yes"
      },
      {
        action: "no",
        label: "No, Keep Current",
        icon: "fa-solid fa-xmark",
        callback: () => "no"
      }
    ]
  });

  // Only record choice if Yes or No was selected; closing/dismissing leaves it unset
  if (choice === "yes" || choice === "no") {
    await game.settings.set(MODULE_ID, "gmPromptAnswered", true);
  }

  if (choice === "yes") {
    await applyGmOptimalSettings(mismatches);
  }
}

async function applyPlayerLoginDefaults() {
  if (game.user.isGM) return;
  if (game.settings.get(MODULE_ID, "playerDefaultsApplied")) return;

  for (const entry of PLAYER_DEFAULT_SETTINGS) {
    if (!isSettingAvailable(entry.module, entry.key)) continue;
    await game.settings.set(entry.module, entry.key, entry.value);
  }

  await game.settings.set(MODULE_ID, "playerDefaultsApplied", true);
}

class BrianHelpersSettingsLauncher extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "brianhelpers-settings-launcher",
    window: { title: "Brian Helpers Settings Check" }
  };

  async _renderHTML() {
    return document.createElement("div");
  }

  async _replaceHTML() {
    await this.close({ animate: false });
    await promptAndApplyOptimalSettings({ force: true });
  }
}

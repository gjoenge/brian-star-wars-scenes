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
  
  game.settings.registerMenu(MODULE_ID, "customAttackEntriesMenu", {
    name: "FFG Custom Attack Animations (By Name)",
    label: "Manage Custom Attack Entries",
    hint: "Add or edit global weapon-name rules (bite, claws, flamer, slugthrower) for FFG Star Wars Enhancements.",
    icon: "fa-solid fa-wand-magic-sparkles",
    type: BrianHelpersCustomEntriesLauncher,
    restricted: true
  });
  
  game.settings.registerMenu(MODULE_ID, "syncBrianItemsMenu", {
	  name: "Sync Brian SW Items & Actors",
	  label: "Sync Items",
	  hint: 'Sync "Brian SW Items" into "Weapons" and "Gear", then update matching items on actors.',
	  icon: "fa-solid fa-rotate",
	  type: BrianHelpersSyncLauncher,
	  restricted: true
  });

  game.settings.register(MODULE_ID, "autoCalcGrenadeDestination", {
    name: "Automate Grenade destination",
    hint: "Automate Grenade destination for players, but still let's a GM decide for NPCs.",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });


});

const { ApplicationV2 } = foundry.applications.api;

class BrianHelpersSyncLauncher extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "brian-helpers-sync-launcher",
    window: {
      title: "Sync Brian SW Items"
    },
    position: {
      width: 420,
      height: "auto"
    }
  };

  async _renderHTML() {
    const container = document.createElement("div");
    container.classList.add("standard-form");
    container.style.padding = "0.5rem";

    const message = document.createElement("p");
    message.textContent =
      'Overwrite matching items in "Weapons" and "Gear" from "Brian SW Items", update matching items on world actors and "Star Wars Adversaries", and import Automated Animations rules?';

    const actions = document.createElement("div");
    actions.style.display = "flex";
    actions.style.justifyContent = "flex-end";
    actions.style.gap = "0.5rem";
    actions.style.marginTop = "1rem";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.textContent = "Cancel";
    cancelBtn.addEventListener("click", () => this.close());

    const runBtn = document.createElement("button");
    runBtn.type = "button";
    runBtn.innerHTML = '<i class="fa-solid fa-rotate"></i> Run Sync';
    runBtn.addEventListener("click", () => {
      runBtn.disabled = true;
      cancelBtn.disabled = true;
      this.close();
      ui.notifications.info("Brian Helpers | Sync started...");
      runModuleItemSync();
    });

    actions.append(cancelBtn, runBtn);
    container.append(message, actions);
    return container;
  }

  async _replaceHTML(result, content) {
    content.replaceChildren(result);
  }
}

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

      for (const statusId of effect.statuses) {
        this.statuses.add(statusId);
      }

      if (effect.parent instanceof Item && effect.transfer) {
        for (const change of effect.changes) {
          if (!change.key) continue;
          effect.apply(this, change);
        }
      }
    }

    if (canvas?.ready) {
      for (const token of this.getActiveTokens(false, true)) {
        token.drawEffects();
      }
    }
  };

  // 2. Add a Status Condition picker onto Foundry's ActiveEffectConfig sheet
  Hooks.on("renderActiveEffectConfig", (app, html) => {
    const effect = app.document;
    const root = html instanceof HTMLElement ? html : html?.[0] ?? app?.element?.[0];
    if (!effect || !root) return;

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

  // 3. Inject the Active Effects tab using Foundry's standard renderItemSheet hook
  Hooks.on("renderItemSheet", (app, html) => {
    const item = app?.document;
    const root = html instanceof HTMLElement ? html : html?.[0] ?? app?.element?.[0];
    if (!item || !root) return;
    if (!root.classList.contains("starwarsffg")) return;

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

    const activateEffectsTab = () => {
      nav.querySelectorAll(".item[data-tab]").forEach(el => el.classList.toggle("active", el === tabBtn));
      body.querySelectorAll(".tab[data-tab]").forEach(el => el.classList.toggle("active", el === tabPanel));
      if (app._tabs?.[0]) app._tabs[0].active = "effects";
    };

    tabBtn.addEventListener("click", (ev) => {
      ev.preventDefault();
      activateEffectsTab();
    });

    if (app._tabs?.length) {
      app._tabs.forEach(t => {
        t.bind(root);
        if (t.active === "effects") activateEffectsTab();
      });
    }

    tabPanel.querySelector('[data-action="effect-create"]')?.addEventListener("click", async (ev) => {
      ev.preventDefault();
      const created = await item.createEmbeddedDocuments("ActiveEffect", [{
        name: item.name,
        img: item.img || "icons/svg/aura.svg",
        origin: item.uuid,
        transfer: true,
        disabled: false
      }]);
      created[0]?.sheet?.render(true);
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
        if (id) await item.deleteEmbeddedDocuments("ActiveEffect", [id]);
      });
    });
  });
}

Hooks.once("ready", () => {
  registerItemActiveEffectsTab();
	game.socket.on(`module.${MODULE_ID}`, async (payload) => {
	  console.log("[GM Socket Received]", {
		channel: `module.${MODULE_ID}`,
		isGM: game.user.isGM,
		payload
	  });
	  if (!game.user.isGM) return;

	  const primaryGM = game.users.find((u) => u.active && u.isGM);
	  if (primaryGM?.id !== game.user.id) return;

	  const scene = game.scenes.get(payload?.sceneId);
	  if (!scene) return;

		if (payload.action === "createBlastMarkTile") {
			const docName = payload.documentName ?? "Tile";
			const docData = payload.documentData ?? payload.tileData;
			if (!docData) return;

			try {
			  const created = await scene.createEmbeddedDocuments(docName, [docData]);
			  console.log(`[GM Created ${docName}]`, created.map((d) => d.id));

			  const createdDoc = created[0];
			  if (
				createdDoc &&
				docName === "Tile" &&
				payload.tokenMagicFilters &&
				typeof TokenMagic !== "undefined"
			  ) {
				setTimeout(async () => {
				  const placeable = canvas.tiles.get(createdDoc.id);
				  if (!placeable) return;
				  if (typeof TokenMagic.addFilters === "function") {
					await TokenMagic.addFilters(placeable, payload.tokenMagicFilters);
				  }
				}, 150);
			  }
			} catch (err) {
			  console.error(`[GM Failed Creating ${docName}]`, err);
			}
			return;
		  }

	  if (payload.action === "deleteSceneTiles") {
		const ids = Array.isArray(payload.tileIds) ? payload.tileIds.filter(Boolean) : [];
		if (ids.length === 0) return;

		try {
		  const deleted = await scene.deleteEmbeddedDocuments("Tile", ids);
		  console.log("[GM Deleted Tiles]", deleted.map((d) => d.id));
		} catch (err) {
		  console.error("[GM Failed Deleting Tiles]", err);
		}
	  }
	});
});

/**
 * Places a grenade blast mark tile directly if GM, or delegates to an active GM
 * via socketlib if invoked by a player.
 */
globalThis.placeGrenadeBlastMark = async function placeGrenadeBlastMark({
  scene = canvas.scene,
  type = "tile",
  data = null,
  x,
  y,
  elevation = 0,
  markSize,
  imgSrc = "SW-Tiles\\damage\\blastmark.webp",
  flags: explicitFlags = null,
  flagScope = "world",
  flagKey = "grenadeBlastMark",
  moduleId = null,
  tokenMagicFilters = null
} = {}) {
  if (!scene) return null;

  const toInt = (val, fallback = 0) => {
    const num = Number(val);
    return Number.isFinite(num) ? Math.round(num) : fallback;
  };

  const modId = moduleId ?? (typeof MODULE_ID !== "undefined" ? MODULE_ID : "brianhelpers");
  const fallbackFlags = explicitFlags ?? {
    [flagScope]: {
      [flagKey]: true
    }
  };

  const docMap = {
    tile: "Tile",
    light: "AmbientLight",
    sound: "AmbientSound"
  };

  const documentName = docMap[type] ?? "Tile";

  let documentData = data;
  if (!documentData) {
    if (documentName === "Tile") {
      const size = toInt(markSize ?? canvas.grid?.size ?? 100, 100);
      const centerX = toInt(x, 0);
      const centerY = toInt(y, 0);
      documentData = {
        texture: { src: imgSrc },
        x: Math.round(centerX - size / 2),
        y: Math.round(centerY - size / 2),
        width: size,
        height: size,
        elevation: toInt(elevation, 0),
        occlusion: { mode: 0 },
        flags: fallbackFlags
      };
    } else {
      documentData = {
        x: toInt(x, 0),
        y: toInt(y, 0),
        elevation: toInt(elevation, 0),
        flags: fallbackFlags
      };
    }
  } else {
    documentData = {
      ...documentData,
      ...(explicitFlags && !documentData.flags ? { flags: explicitFlags } : {})
    };
    if (documentData.x !== undefined) documentData.x = toInt(documentData.x, 0);
    if (documentData.y !== undefined) documentData.y = toInt(documentData.y, 0);
    if (documentData.width !== undefined) documentData.width = toInt(documentData.width, 100);
    if (documentData.height !== undefined) documentData.height = toInt(documentData.height, 100);
    if (documentData.elevation !== undefined) documentData.elevation = toInt(documentData.elevation, 0);
  }

  if (game.user.isGM) {
    const [created] = await scene.createEmbeddedDocuments(documentName, [documentData]);
    if (created && documentName === "Tile" && tokenMagicFilters && typeof TokenMagic !== "undefined") {
      setTimeout(async () => {
        const placeable = canvas.tiles.get(created.id);
        if (!placeable) return;
        if (typeof TokenMagic.addFilters === "function") {
          await TokenMagic.addFilters(placeable, tokenMagicFilters);
        }
      }, 150);
    }
    return created?.id ?? null;
  }

  const activeGM = game.users.find((u) => u.active && u.isGM);
  if (!activeGM) {
    ui.notifications.warn(`Could not place ${documentName}: no active GM is online.`);
    return null;
  }

  game.socket.emit(`module.${modId}`, {
    action: "createBlastMarkTile",
    sceneId: scene.id,
    documentName,
    documentData,
    tileData: documentName === "Tile" ? documentData : undefined,
    tokenMagicFilters
  });

  return null;
};

globalThis.deleteSceneTiles = async function deleteSceneTiles({
  scene = canvas.scene,
  tileIds = [],
  moduleId = null
} = {}) {
  const ids = Array.isArray(tileIds) ? tileIds.filter(Boolean) : [];
  if (!scene || ids.length === 0) return false;

  if (game.user.isGM) {
    await scene.deleteEmbeddedDocuments("Tile", ids);
    return true;
  }

  const activeGM = game.users.find((u) => u.active && u.isGM);
  if (!activeGM) {
    ui.notifications.warn("Could not remove tile: no active GM is online.");
    return false;
  }

  const modId = moduleId ?? (typeof MODULE_ID !== "undefined" ? MODULE_ID : "brianhelpers");
  game.socket.emit(`module.${modId}`, {
    action: "deleteSceneTiles", // or whatever action name your GM socket listener handles
    sceneId: scene.id,
    tileIds: ids
  });

  return true;
};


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
  // Support both raw HTMLElement (v13 ApplicationV2) and jQuery fallback if wrapped
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;

  const col = root.querySelector(".col.left") ?? root.querySelector(".left");
  if (!col) return;

  // 1. Genesys Range Overlay toggle button on col.left
  if (
    game.settings?.settings?.has(FULL_GENESYS_RANGE_OVERLAY_KEY) &&
    !col.querySelector("[data-action='toggle-genesys-range-overlay']")
  ) {
    const isEnabled = Boolean(game.settings.get(GENESYS_MODULE_ID, RANGE_OVERLAY_SETTING_KEY));

    const rangeBtn = document.createElement("button");
    rangeBtn.type = "button";
    rangeBtn.className = `control-icon${isEnabled ? " active" : ""}`;
    rangeBtn.dataset.action = "toggle-genesys-range-overlay";
    rangeBtn.title = `Genesys Range Bands: ${isEnabled ? "Shown" : "Hidden"} (Click to toggle)`;
    rangeBtn.setAttribute("aria-pressed", String(isEnabled));
    rangeBtn.innerHTML = `<i class="fas fa-bullseye"></i>`;

    rangeBtn.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();

      const nextState = !Boolean(game.settings.get(GENESYS_MODULE_ID, RANGE_OVERLAY_SETTING_KEY));
      await setGenesysRangeOverlayVisibility(nextState);

      rangeBtn.classList.toggle("active", nextState);
      rangeBtn.setAttribute("aria-pressed", String(nextState));
      rangeBtn.title = `Genesys Range Bands: ${nextState ? "Shown" : "Hidden"} (Click to toggle)`;
    });

    col.append(rangeBtn);
  }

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

    // Round to 1 decimal place to match GFOE's step: 0.1 and keep strictly increasing within [0.1, 500]
    let scaled = Math.round(baseVal * factor * 10) / 10;
    scaled = Math.max(0.1, Math.min(500, scaled));
    if (scaled <= previous) {
      scaled = Math.min(500, Math.round((previous + 0.1) * 10) / 10);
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
  { module: "genesys-ffg-options-enhancer", key: "rangeFillOpacity", value: 0.15, label: "Genesys FFG Enhancer: Fill opacity (0.15)" },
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

// Catch Vest

async function setCatchVestSoak(catchVest, desiredSoak) {
  const soakEffect = catchVest.effects?.find(eff =>
    Array.isArray(eff.changes) && eff.changes.some(c => c.key === "system.stats.soak.value")
  );
  if (!soakEffect) return false;

  const changeIndex = soakEffect.changes.findIndex(c => c.key === "system.stats.soak.value");
  const currentVal = Number(soakEffect.changes[changeIndex].value);

  if (currentVal === desiredSoak) return false;

  const updatedChanges = foundry.utils.deepClone(soakEffect.changes);
  updatedChanges[changeIndex].value = String(desiredSoak);

  await soakEffect.update({ changes: updatedChanges });
  return true;
}

Hooks.on("renderChatMessageHTML", async (message, html, context) => {
  if (!game.user.isGM) return;
  if (Date.now() - message.timestamp > 10000) return;

  const itemDisplay = html.querySelector(".item-display");
  if (!itemDisplay) return;

  const targets = Array.from(message.author?.targets ?? game.user.targets);
  if (!targets.length) return;

  const speaker = message.speaker;
  const attacker = speaker.token
    ? canvas.tokens?.get(speaker.token)?.actor
    : game.actors.get(speaker.actor);

  const weapon = attacker?.items.get(itemDisplay.dataset.itemId);
  if (weapon && weapon.type !== "weapon") return;

  const isEnergy = classifyWeaponAsEnergy(weapon);
  const desiredSoak = isEnergy ? 2 : 1;

  for (const token of targets) {
    const targetActor = token.actor;
    if (!targetActor) continue;

    const catchVest = targetActor.items.find(i =>
      i.name.toLowerCase().includes("catch vest") &&
      (i.system?.equippable?.equipped ?? i.system?.equipped ?? true)
    );
    if (!catchVest) continue;

    const changed = await setCatchVestSoak(catchVest, desiredSoak);
    if (changed) {
      ui.notifications.info(
        `${targetActor.name}'s Catch Vest soak set to +${desiredSoak} (${isEnergy ? "Energy" : "Kinetic/Melee"}).`
      );
    }
  }
});

function classifyWeaponAsEnergy(weapon) {
  if (!weapon) return false;

  const tags = Array.isArray(weapon.system?.metadata?.tags)
    ? weapon.system.metadata.tags.map(t => String(t).toLowerCase().trim()).filter(Boolean)
    : [];

  // When tags exist on the item, require "energy weapon" explicitly
  if (tags.length > 0) {
    return tags.includes("energy weapon");
  }

  // Fallback for un-tagged weapons (e.g., scenario NPC items)
  const skill = weapon.system?.skill?.value?.toLowerCase() ?? "";
  const name = weapon.name.toLowerCase();

  if (skill === "lightsaber" || name.includes("lightsaber")) return true;
  if (skill === "brawl" || skill === "melee") return false;

  const energyKeywords = ["blaster", "laser", "ion", "stun", "plasma", "bowcaster", "disruptor", "flame"];
  if (energyKeywords.some(kw => name.includes(kw))) return true;

  const hasStunSetting = weapon.items?.some(mod => mod.name.toLowerCase().includes("stun setting"));
  if (hasStunSetting) return true;

  return false;
}



function resolveActorFromSheetApp(app) {
  if (app?.actor) return app.actor;
  if (app?.document?.documentName === "Actor") return app.document;
  if (app?.object?.documentName === "Actor") return app.object;
  return null;
}

async function renderEffectsTabBody(actor, container) {
  const effects = Array.from(actor.effects ?? []);
  const rowsHtml = effects.length
    ? effects.map((eff) => `
        <li class="item flexrow" data-effect-id="${eff.id}" style="align-items:center;gap:8px;padding:4px 6px;">
          <img src="${eff.img || "icons/svg/aura.svg"}" width="24" height="24" style="flex:0 0 24px;">
          <span style="flex:1;${eff.disabled ? "opacity:0.55;text-decoration:line-through;" : ""}">${eff.name}</span>
          <a class="effect-control" data-action="toggle" title="${eff.disabled ? "Enable" : "Disable"}"><i class="fas ${eff.disabled ? "fa-check-circle" : "fa-pause-circle"}"></i></a>
          <a class="effect-control" data-action="edit" title="Edit Effect"><i class="fas fa-edit"></i></a>
          <a class="effect-control" data-action="delete" title="Delete Effect"><i class="fas fa-trash"></i></a>
        </li>
      `).join("")
    : `<li style="padding:8px;opacity:0.75;">No Active Effects on this actor.</li>`;

  container.innerHTML = `
    <ul class="items">
      <li class="items-header flexrow">
        <div class="header-name">Active Effects</div>
        <a class="effect-control" data-action="create" title="Add Active Effect"><i class="far fa-plus-square"></i></a>
      </li>
      <ul class="items-list">${rowsHtml}</ul>
    </ul>
  `;

  container.querySelectorAll(".effect-control").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const action = btn.dataset.action;
      const li = btn.closest("[data-effect-id]");
      const effect = li ? actor.effects.get(li.dataset.effectId) : null;

      if (action === "create") {
        await actor.createEmbeddedDocuments("ActiveEffect", [{
          name: "New Active Effect",
          img: "icons/svg/aura.svg",
          disabled: false
        }]);
        await renderEffectsTabBody(actor, container);
      } else if (!effect) {
        return;
      } else if (action === "toggle") {
        await effect.update({ disabled: !effect.disabled });
        await renderEffectsTabBody(actor, container);
      } else if (action === "edit") {
        effect.sheet?.render(true);
      } else if (action === "delete") {
        await effect.delete();
        await renderEffectsTabBody(actor, container);
      }
    });
  });
}

function setActiveEffectsTab(root, activateEffects) {
  const nav = root.querySelector('nav.sheet-tabs.tabs[data-group="primary"]');
  const body = root.querySelector("section.sheet-body");
  if (!nav || !body) return;

  const links = Array.from(nav.querySelectorAll("a.item[data-tab]"));
  const panes = Array.from(body.querySelectorAll(':scope > .tab[data-tab], :scope > [data-tab]'));

  if (activateEffects) {
    links.forEach((a) => a.classList.toggle("active", a.dataset.tab === "effects"));
    panes.forEach((p) => {
      const isTarget = p.dataset.tab === "effects";
      p.classList.toggle("active", isTarget);
      p.style.display = isTarget ? "" : "none";
    });
  } else {
    const activeLink = links.find((a) => a.classList.contains("active"));
    const activeTab = activeLink?.dataset.tab;
    panes.forEach((p) => {
      if (p.dataset.tab === "effects") {
        p.classList.remove("active");
        p.style.display = "none";
      } else if (activeTab) {
        const match = p.dataset.tab === activeTab;
        p.classList.toggle("active", match);
        p.style.display = match ? "" : "none";
      }
    });
  }
}

async function injectSwffgNpcEffectsTab(app, html) {
  const actor = resolveActorFromSheetApp(app);
  if (!actor) return;
  if (actor.type === "character") return;

  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;

  const nav = root.querySelector('nav.sheet-tabs.tabs[data-group="primary"]');
  const body = root.querySelector("section.sheet-body");
  if (!nav || !body) return;

  let tabLink = nav.querySelector('a.item[data-tab="effects"]');
  if (!tabLink) {
    tabLink = document.createElement("a");
    tabLink.className = "item";
    tabLink.dataset.tab = "effects";
    tabLink.title = "Active Effects";
    tabLink.innerHTML = '<i class="far fa-star"></i>';
    nav.appendChild(tabLink);
  }

  let tabPane = body.querySelector(':scope > .tab[data-tab="effects"]');
  if (!tabPane) {
    tabPane = document.createElement("div");
    tabPane.className = "tab effects";
    tabPane.dataset.group = "primary";
    tabPane.dataset.tab = "effects";
    tabPane.style.display = "none";
    body.appendChild(tabPane);
  }

  await renderEffectsTabBody(actor, tabPane);

  if (!tabLink.dataset.swffgEffectsBound) {
    tabLink.dataset.swffgEffectsBound = "true";
    tabLink.addEventListener("click", (ev) => {
      ev.preventDefault();
      setActiveEffectsTab(root, true);
    });
  }

  // When another tab is clicked, hide our custom pane and let the sheet show that tab
  if (!nav.dataset.swffgEffectsNavBound) {
    nav.dataset.swffgEffectsNavBound = "true";
    nav.addEventListener("click", (ev) => {
      const clicked = ev.target.closest("a.item[data-tab]");
      if (!clicked || clicked.dataset.tab === "effects") return;
      // Defer one tick so the sheet's own click listener updates .active on the clicked tab
      setTimeout(() => setActiveEffectsTab(root, false), 0);
    });
  }
}

Hooks.on("renderActorSheetV2", injectSwffgNpcEffectsTab);
Hooks.on("renderApplicationV2", (app, html) => {
  if (app?.constructor?.name?.includes("ActorSheetFFGV2")) {
    injectSwffgNpcEffectsTab(app, html);
  }
});
Hooks.on("renderActorSheet", injectSwffgNpcEffectsTab);


// Update the view of Character Pilot for better GM control
// Shorter actor list
// Auto select current actor
function getSceneActorIds() {
  const tokens = canvas?.scene?.tokens ?? [];
  const ids = new Set();
  for (const tokenDoc of tokens) {
    const id = tokenDoc.actorId ?? tokenDoc.actor?.id;
    if (id) ids.add(id);
  }
  return ids;
}

function getControlledActorId() {
  const controlled = canvas?.tokens?.controlled ?? [];
  if (!controlled.length) return null;
  const last = controlled[controlled.length - 1];
  return last?.actor?.id ?? null;
}

function syncPilotActorSelect() {
  const pilotEl = document.getElementById("gfoe-character-pilot");
  if (!pilotEl) return false;

  const select = pilotEl.querySelector('select[data-role="actor-select"]');
  if (!select) return false;

  // 1. Filter dropdown options to actors currently on the active scene
  const sceneActorIds = getSceneActorIds();
  if (sceneActorIds.size > 0) {
    for (const opt of Array.from(select.options)) {
      if (!sceneActorIds.has(opt.value)) {
        opt.remove();
      }
    }
  }

  // 2. Auto-select the last controlled token's actor if available
  const targetId = getControlledActorId();
  if (!targetId) return false;

  const hasOption = Array.from(select.options).some((opt) => opt.value === targetId);
  if (!hasOption) return false;

  if (select.value !== targetId) {
    select.value = targetId;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }
  return true;
}

function schedulePilotSync() {
  syncPilotActorSelect();
  setTimeout(syncPilotActorSelect, 50);
  setTimeout(syncPilotActorSelect, 200);
}

Hooks.on("controlToken", () => {
  schedulePilotSync();
});

Hooks.on("renderApplicationV2", (app) => {
  if (app?.id === "gfoe-character-pilot" || app?.element?.id === "gfoe-character-pilot") {
    schedulePilotSync();
  }
});

// Keep the dropdown updated if tokens are added/removed on the scene or scenes change
Hooks.on("createToken", (tokenDoc) => {
  if (tokenDoc.parent?.id === canvas?.scene?.id) schedulePilotSync();
});

Hooks.on("deleteToken", (tokenDoc) => {
  if (tokenDoc.parent?.id === canvas?.scene?.id) schedulePilotSync();
});

Hooks.on("canvasReady", () => {
  schedulePilotSync();
});


// Simple turn to face the target on attacks
Hooks.on("renderChatMessageHTML", async (message, html) => {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;

  const isAttackCard = Boolean(root.querySelector(".starwarsffg.dice-roll .item-display"));
  if (!isAttackCard) return;

  const speakerToken =
    canvas.tokens?.get(message.speaker?.token) ??
    canvas.tokens?.placeables?.find((t) => message.speaker?.actor && t.actor?.id === message.speaker.actor) ??
    null;
  if (!speakerToken || speakerToken.document.lockRotation) return;

  const targetToken = Array.from(game.user?.targets ?? [])[0] ?? null;
  if (!targetToken || targetToken.id === speakerToken.id) return;

  const from = speakerToken.center;
  const to = targetToken.center;

  const angleDeg = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI - 90;
  const normalizedRotation = ((angleDeg % 360) + 360) % 360;

  await speakerToken.document.update({ rotation: normalizedRotation });
});


// Fix SW encumbrance missing effect names
Hooks.on("preCreateActiveEffect", (effect, data) => {
  if (!data.name && data.label) {
    effect.updateSource({ name: data.label });
  }
});

// Custom override animations button
Hooks.once("ready", () => {
    window._brianFocusTargetNext = false;

    if (game.ffg?.RollFFG?.prototype?.toMessage) {
        const origToMessage = game.ffg.RollFFG.prototype.toMessage;
        game.ffg.RollFFG.prototype.toMessage = function (...args) {
            try {
                const itemId = this.data?._id;
                const speaker = args[0]?.speaker || ChatMessage.getSpeaker();
                const actor = ChatMessage.getSpeakerActor(speaker);
                const item = actor?.items?.get(itemId);
                const ffgFlag = item?.getFlag("ffg-star-wars-enhancements", "attack-animation");

                if (ffgFlag?.focus_target) {
                    window._brianFocusTargetNext = true;
                    setTimeout(() => { window._brianFocusTargetNext = false; }, 1500);
                }
            } catch (e) {
                console.warn(`${MODULE_ID} | Error reading focus_target flag:`, e);
            }
            return origToMessage.apply(this, args);
        };
    }

    // Adjust FXMaster's playVideo config when focus_target is true on the rolled weapon
    if (canvas?.specials?.playVideo) {
        const origPlayVideo = canvas.specials.playVideo.bind(canvas.specials);
        canvas.specials.playVideo = function (config, ...rest) {
            if (window._brianFocusTargetNext && game.user.targets.size > 0) {
                const target = Array.from(game.user.targets)[0];
                config.position = target.center;
                config.anchor = { x: 0.5, y: 0.5 };
                config.angle = 0;
                config.scale = { x: 0.5, y: 0.5 };
            }
            return origPlayVideo(config, ...rest);
        };
    }
});


Hooks.on("renderItemSheetFFGV2", async (app, html, data) => {
    if (!game.user.isGM) return;

    const item = app.document ?? app.item;
    if (!item || item.type !== "weapon") return;

    const isLocked = Boolean(item.pack && game.packs.get(item.pack)?.locked);
    const hasOldFlag = item.getFlag(MODULE_ID, "disableFFGAnim") !== undefined;
    const isOverride = item.getFlag(MODULE_ID, "overrideFFGAnim") ?? false;
    const ffgFlag = item.getFlag("ffg-star-wars-enhancements", "attack-animation");

    // Auto-cleanup leftover flags if Override is OFF
    if (!isLocked && !isOverride && (ffgFlag != null || hasOldFlag)) {
        if (hasOldFlag) await item.setFlag(MODULE_ID, "disableFFGAnim", null);
        if (ffgFlag != null) await item.setFlag("ffg-star-wars-enhancements", "attack-animation", null);
    }

    const cleanFfgFlag = isOverride && ffgFlag ? ffgFlag : {};
    const animFile = cleanFfgFlag.animation_file ?? "";
    const soundFile = cleanFfgFlag.sound_file ?? "";
    const focusTarget = Boolean(cleanFfgFlag.focus_target);
    const rawCount = cleanFfgFlag.animation_count ?? "";
    const displayCount = rawCount === "1-0" && !animFile ? "" : rawCount;

    const overrideUI = $(`
        <div class="brian-ffg-override-wrapper" style="width: 100%; margin-top: 6px; pointer-events: auto;">
            <div class="container flex-group-center weapon-values special">
                <div class="resource single">
                    <div class="attribute flex-group-center">
                        <div class="block-background">
                            <div class="block-title">Override FFG Anim</div>
                            <div class="block-attribute" style="display: flex; justify-content: center; align-items: center; gap: 8px;">
                                <a class="override-ffg-anim-btn" style="cursor: pointer; font-size: 16px; padding: 2px 6px;" title="${isLocked ? 'Unlock Compendium to edit' : 'Toggle FFG Animation Override'}">
                                    <i class="${isOverride ? 'fas fa-check-square' : 'far fa-square'}"></i>
                                </a>
                                <a class="reset-ffg-anim-btn" style="cursor: pointer; font-size: 13px; color: #888; padding: 2px 4px;" title="Force Clear All FFG Animation Flags">
                                    <i class="fas fa-broom"></i>
                                </a>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div class="override-ffg-fields" style="display: ${isOverride ? "block" : "none"}; margin-top: 6px; padding: 6px; border: 1px solid rgba(0,0,0,0.2); border-radius: 4px; background: rgba(0,0,0,0.04);">
                <div class="form-group" style="display: flex; align-items: center; gap: 6px; margin-bottom: 4px;">
                    <label style="flex: 0 0 95px; font-weight: bold; font-size: 11px;">Animation File</label>
                    <input type="text" class="ffg-anim-path" value="${animFile}" placeholder="Blank = none (use AA/Macro)" style="flex: 1; height: 24px; font-size: 11px;">
                    <button type="button" class="ffg-file-picker" data-type="video" data-target=".ffg-anim-path" title="Browse Video" style="flex: 0 0 28px; height: 24px; line-height: 20px; padding: 0;">
                        <i class="fas fa-file-import"></i>
                    </button>
                </div>

                <div class="form-group" style="display: flex; align-items: center; gap: 6px; margin-bottom: 4px;">
                    <label style="flex: 0 0 95px; font-weight: bold; font-size: 11px;">Sound File</label>
                    <input type="text" class="ffg-sound-path" value="${soundFile}" placeholder="Blank = silent" style="flex: 1; height: 24px; font-size: 11px;">
                    <button type="button" class="ffg-file-picker" data-type="audio" data-target=".ffg-sound-path" title="Browse Audio" style="flex: 0 0 28px; height: 24px; line-height: 20px; padding: 0;">
                        <i class="fas fa-file-import"></i>
                    </button>
                </div>

                <div class="form-group" style="display: flex; align-items: center; gap: 6px; margin-bottom: 4px;">
                    <label style="flex: 0 0 95px; font-weight: bold; font-size: 11px;" title="Format: 1-1 for 1 shot, 1-3 for 3 shots. Leave blank for auto.">Shot Count</label>
                    <input type="text" class="ffg-anim-count" value="${displayCount}" placeholder="e.g. 1-1 or 1-3 (blank = auto)" style="flex: 1; height: 24px; font-size: 11px;">
                </div>

                <div class="form-group" style="display: flex; align-items: center; gap: 6px;">
                    <label style="flex: 0 0 95px; font-weight: bold; font-size: 11px;" title="Play animation centered on the target token instead of stretching a beam from the attacker.">Focus Target</label>
                    <a class="ffg-focus-target-btn" style="cursor: pointer; font-size: 15px; padding: 1px 4px;" title="Toggle Focus Target">
                        <i class="${focusTarget ? 'fas fa-check-square' : 'far fa-square'}"></i>
                    </a>
                    <span style="font-size: 11px; color: #555;">Center on target (for bites, claws, explosions)</span>
                </div>
            </div>
        </div>
    `);

    const configTab = html.find('.tab[data-tab="configuration"]');
    configTab.find(".brian-ffg-override-wrapper").remove();
    configTab.append(overrideUI);

    let currentEnabled = isOverride;
    let currentFocusTarget = focusTarget;

    const syncFlags = async (enabledState) => {
        if (isLocked) {
            ui.notifications.warn("This weapon is in a locked Compendium. Unlock it or edit the Actor's copy.");
            return;
        }

        const animation_file = overrideUI.find(".ffg-anim-path").val().trim();
        const sound_file = overrideUI.find(".ffg-sound-path").val().trim();
        let animation_count = overrideUI.find(".ffg-anim-count").val().trim();

        if (!enabledState) {
            await item.setFlag(MODULE_ID, "overrideFFGAnim", null);
            await item.setFlag(MODULE_ID, "disableFFGAnim", null);
            await item.setFlag("ffg-star-wars-enhancements", "attack-animation", null);
            return;
        }

        if (!animation_file && !animation_count) {
            animation_count = "1-0";
        } else if (animation_file && !animation_count) {
            animation_count = "1-1";
        }

        await item.setFlag(MODULE_ID, "overrideFFGAnim", true);
        if (item.getFlag(MODULE_ID, "disableFFGAnim") !== undefined) {
            await item.setFlag(MODULE_ID, "disableFFGAnim", null);
        }
        await item.setFlag("ffg-star-wars-enhancements", "attack-animation", {
            animation_file,
            sound_file,
            animation_count,
            focus_target: currentFocusTarget
        });
    };

    overrideUI.find(".override-ffg-anim-btn").on("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (isLocked) {
            ui.notifications.warn("Unlock the Compendium first to modify this weapon's flags.");
            return;
        }
        currentEnabled = !currentEnabled;
        overrideUI.find(".override-ffg-anim-btn i").attr("class", currentEnabled ? "fas fa-check-square" : "far fa-square");
        overrideUI.find(".override-ffg-fields").toggle(currentEnabled);
        await syncFlags(currentEnabled);
    });

    overrideUI.find(".ffg-focus-target-btn").on("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (isLocked) return;
        currentFocusTarget = !currentFocusTarget;
        overrideUI.find(".ffg-focus-target-btn i").attr("class", currentFocusTarget ? "fas fa-check-square" : "far fa-square");
        await syncFlags(currentEnabled);
    });

    overrideUI.find(".reset-ffg-anim-btn").on("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (isLocked) return;
        currentEnabled = false;
        currentFocusTarget = false;
        overrideUI.find(".override-ffg-anim-btn i").attr("class", "far fa-square");
        overrideUI.find(".ffg-focus-target-btn i").attr("class", "far fa-square");
        overrideUI.find(".ffg-anim-path, .ffg-sound-path, .ffg-anim-count").val("");
        overrideUI.find(".override-ffg-fields").hide();
        await syncFlags(false);
        ui.notifications.info(`Cleared all custom FFG animation flags from ${item.name}.`);
    });

    overrideUI.find(".ffg-anim-path, .ffg-sound-path, .ffg-anim-count").on("change", async (event) => {
        event.stopPropagation();
        await syncFlags(currentEnabled);
    });

    overrideUI.find(".ffg-file-picker").on("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const btn = event.currentTarget;
        const targetInput = overrideUI.find(btn.dataset.target);
        const pickerType = btn.dataset.type;

        const FP = foundry.applications?.apps?.FilePicker?.implementation ?? FilePicker;
        new FP({
            type: pickerType,
            current: targetInput.val(),
            callback: async (path) => {
                targetInput.val(path);
                await syncFlags(currentEnabled);
            }
        }).render(true);
    });
});



// Drag item from actor to sidebar
Hooks.on("renderItemDirectory", (app, html) => {
  const dropTarget = html.querySelector(".directory-list") ?? html;

  // Guard against attaching multiple listeners if the element is reused on re-render
  if (dropTarget.dataset.actorItemDropBound) return;
  dropTarget.dataset.actorItemDropBound = "true";

  // Use capture phase (true) to intercept before Foundry's built-in _onDrop handler
  dropTarget.addEventListener("drop", async (event) => {
    const data = foundry.applications.ux.TextEditor.getDragEventData(event);
    if (data?.type !== "Item" || !data?.uuid) return;

    const sourceItem = await fromUuid(data.uuid);
    if (!(sourceItem?.parent instanceof Actor)) return;

    // Stop Foundry's native directory drop handler from also creating the item
    event.preventDefault();
    event.stopImmediatePropagation();

    const itemData = sourceItem.toObject();
    delete itemData._id;

    const folderElement = event.target.closest(".folder");
    if (folderElement) {
      itemData.folder = folderElement.dataset.folderId;
    }

    await Item.create(itemData);
    ui.notifications.info(`Created blueprint item: ${itemData.name}`);
  }, true);
});

// add custom animation options
const DEFAULT_CUSTOM_ENTRIES = [
    {
        name: "Autopistol",
        animation: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Ranged/Bullet_03_Regular_Orange_30ft_1600x400.webm",
        animation_count: "",
        focus_target: false,
        sound: "modules/brianhelpers/sounds/weapons/rifle-gunshot-99749.mp3"
    },
    {
        name: "slug",
        animation: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Ranged/Bullet_03_Regular_Orange_30ft_1600x400.webm",
        animation_count: "1-3",
        focus_target: false,
        sound: "modules/brianhelpers/sounds/weapons/rifle-gunshot-99749.mp3"
    },
    {
        name: "Arquebus",
        animation: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Ranged/Bullet_03_Regular_Orange_30ft_1600x400.webm",
        animation_count: "1-1",
        focus_target: false,
        sound: "modules/brianhelpers/sounds/weapons/rifle-gunshot-99749.mp3"
    },
    {
        name: "scatter",
        animation: "modules/jb2a_patreon/Library/Generic/Template/Line/Projectile/VolleyProjectileBullet001_001_01_Line_OrangeYellow_30ft_1600x400.webm",
        animation_count: "1-1",
        focus_target: false,
        sound: "modules/brianhelpers/sounds/weapons/shotgun.ogg"
    },
    {
        name: "throwing dagger",
        animation: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Ranged/Dagger01_01_Regular_White_30ft_1600x400.webm",
        animation_count: "1-1",
        focus_target: false,
        sound: "modules/blfx-assets-pack01/sounds/pack6/blfx_throw_1.ogg"
    },
    {
        name: "vibroknife",
        animation: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Melee/Dagger02_01_Regular_White_800x600.webm",
        animation_count: "1-1",
        focus_target: false,
        sound: "modules/brianhelpers/sounds/weapons/vibro_light.ogg"
    },
    {
        name: "vibroblade",
        animation: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Melee/Dagger02_01_Regular_White_800x600.webm",
        animation_count: "1-1",
        focus_target: false,
        sound: "modules/brianhelpers/sounds/weapons/vibro_light.ogg"
    },
    {
        name: "vibrodagger",
        animation: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Melee/Dagger02_01_Regular_White_800x600.webm",
        animation_count: "1-1",
        focus_target: false,
        sound: "modules/brianhelpers/sounds/weapons/vibro_light.ogg"
    },
    {
        name: "Vibrosaw",
        animation: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Melee/Group01/MeleeAttack01_SwordChainSaw01_02_800x600.webm",
        animation_count: "1-1",
        focus_target: false,
        sound: "modules/brianhelpers/sounds/weapons/vibro_heavy.ogg"
    },
    {
        name: "Vibrosword",
        animation: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Melee/GreatSword01_Fire_Regular_White_800x600.webm",
        animation_count: "1-1",
        focus_target: false,
        sound: "modules/brianhelpers/sounds/weapons/vibro_heavy.ogg"
    },
    {
        name: "Vibro-Greatsword",
        animation: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Melee/GreatSword01_Fire_Regular_White_800x600.webm",
        animation_count: "1-1",
        focus_target: false,
        sound: "modules/brianhelpers/sounds/weapons/vibro_heavy.ogg"
    },
    {
        name: "Vibrospear",
        animation: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Melee/Spear01_Fire_Regular_White_800x600.webm",
        animation_count: "1-1",
        focus_target: false,
        sound: "modules/brianhelpers/sounds/weapons/vibro_heavy.ogg"
    },
    {
        name: "Vibro-Glaive",
        animation: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Melee/Glaive01_02_Regular_White_800x600.webm",
        animation_count: "1-1",
        focus_target: false,
        sound: "modules/brianhelpers/sounds/weapons/vibro_heavy.ogg"
    },
    {
        name: "Vibrorapier",
        animation: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Melee/Rapier01_Fire_Regular_White_800x600.webm",
        animation_count: "1-1",
        focus_target: false,
        sound: "modules/brianhelpers/sounds/weapons/vibro_heavy.ogg"
    },
    {
        name: "Vibro-ax",
        animation: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Melee/HandAxe02_Fire_Regular_White_800x600.webm",
        animation_count: "1-1",
        focus_target: false,
        sound: "modules/brianhelpers/sounds/weapons/vibro_heavy.ogg"
    },
    {
        name: "Vibrorang (Ranged)",
        animation: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Ranged/Boomerang02_02_Regular_White_30ft_1600x400.webm",
        animation_count: "1-1",
        focus_target: false,
        sound: "modules/blfx-assets-pack01/sounds/pack7/blfx_range_light_hammer_throw_1.ogg"
    },
    {
        name: "Vibrorang (Melee)",
        animation: "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Ranged/Boomerang02_01_Regular_White_30ft_1600x400.webm",
        animation_count: "1-1",
        focus_target: false,
        sound: "modules/brianhelpers/sounds/weapons/vibro_light.ogg"
    },
    {
        name: "teeth",
        animation: "modules/blfx-assets-pack01/artwork/06-ability/bite/Bite_1_COLOR_1_1200x1200.webm",
        animation_count: "1-1",
        focus_target: true,
        sound: "modules/brianhelpers/sounds/weapons/biteattack.mp3"
    },
    {
        name: "jaws",
        animation: "modules/blfx-assets-pack01/artwork/06-ability/bite/Bite_1_COLOR_1_1200x1200.webm",
        animation_count: "1-1",
        focus_target: true,
        sound: "modules/brianhelpers/sounds/weapons/biteattack.mp3"
    },
    {
        name: "mandibles",
        animation: "modules/blfx-assets-pack01/artwork/06-ability/bite/Bite_1_COLOR_1_1200x1200.webm",
        animation_count: "1-1",
        focus_target: true,
        sound: "modules/brianhelpers/sounds/weapons/biteattack.mp3"
    },
    {
        name: "bite",
        animation: "modules/blfx-assets-pack01/artwork/06-ability/bite/Bite_1_COLOR_1_1200x1200.webm",
        animation_count: "1-1",
        focus_target: true,
        sound: "modules/brianhelpers/sounds/weapons/biteattack.mp3"
    },
    {
        name: "claws",
        animation: "modules/blfx-assets-pack01/artwork/06-ability/claw/Claw_1_ON_TARGET_COLOR_1_1200x1200.webm",
        animation_count: "1-1",
        focus_target: true,
        sound: "modules/brianhelpers/sounds/weapons/scorpion-claw-attack-2.mp3"
    },
    {
        name: "talons",
        animation: "modules/blfx-assets-pack01/artwork/06-ability/claw/Claw_1_ON_TARGET_COLOR_1_1200x1200.webm",
        animation_count: "1-1",
        focus_target: true,
        sound: "modules/brianhelpers/sounds/weapons/talon-swing.mp3"
    }
];

class BrianHelpersCustomEntriesLauncher extends FormApplication {
    static get defaultOptions() {
        return foundry.utils.mergeObject(super.defaultOptions, {
            id: "brianhelpers-custom-entries-launcher",
            title: "Manage Custom Attack Entries",
            template: "templates/hud/dialog.html"
        });
    }

    render() {
        openCustomAttackEntriesDialog();
        return this;
    }

    async _updateObject() {}
}

/**
 * Replaces the broken "[object Object]" field in FFG Enhancements' Attack Animation settings window
 * with a proper button that opens our manager—preventing accidental data wipe on Save!
 */
Hooks.on("renderApplication", (app, html) => {
    const brokenInput = html.find('input[name="ffg-star-wars-enhancements.attack-animation-custom-entries"]');
    if (!brokenInput.length) return;

    const formGroup = brokenInput.closest(".form-group");
    formGroup.html(`
        <label><i class="fas fa-list"></i>&nbsp;Custom Weapon Name Rules</label>
        <div class="form-fields">
            <button type="button" class="brian-open-custom-entries" style="width: 100%;">
                <i class="fas fa-edit"></i> Manage Custom Attack Entries (Bite, Claws, Grenade, etc.)
            </button>
        </div>
        <p class="notes">Managed via Brian Helpers to prevent "[object Object]" corruption on save.</p>
    `);

    formGroup.find(".brian-open-custom-entries").on("click", (e) => {
        e.preventDefault();
        openCustomAttackEntriesDialog();
    });
});

/**
 * Interactive UI to add, edit, delete, or seed custom attack-animation entries.
 */
function openCustomAttackEntriesDialog() {
    let raw = game.settings.get("ffg-star-wars-enhancements", "attack-animation-custom-entries");
    // Recover cleanly if the broken settings form previously corrupted it into "[object Object]"
    let entries = Array.isArray(raw) ? foundry.utils.deepClone(raw) : [
        {
            name: "grenade",
            animation: "modules/jb2a_patreon/Library/Generic/Explosion/Explosion_01_Orange_400x400.webm",
            animation_count: "1-1",
            focus_target: true,
            sound: "modules/ffg-star-wars-enhancements/audio/explosion.mp3"
        }
    ];

    const renderRows = (list) => {
        return list.map((entry, idx) => `
            <div class="brian-entry-row" data-idx="${idx}" style="border: 1px solid rgba(0,0,0,0.2); border-radius: 4px; padding: 6px; margin-bottom: 6px; background: rgba(0,0,0,0.03);">
                <div style="display: flex; gap: 6px; align-items: center; margin-bottom: 4px;">
                    <input type="text" class="ce-name" value="${entry.name ?? ""}" placeholder="Weapon keyword (e.g. bite, flame)" style="flex: 1; height: 24px; font-weight: bold;">
                    <input type="text" class="ce-count" value="${entry.animation_count ?? "1-1"}" placeholder="Count (1-1)" title="1-1 = 1 shot, 1-0 = 0 shots (suppress)" style="flex: 0 0 65px; height: 24px; text-align: center;">
                    <label style="display: flex; align-items: center; gap: 3px; font-size: 11px; white-space: nowrap;" title="Center animation on target token">
                        <input type="checkbox" class="ce-focus" ${entry.focus_target ? "checked" : ""}> Focus Target
                    </label>
                    <button type="button" class="ce-delete" title="Delete Rule" style="flex: 0 0 26px; height: 24px; padding: 0; color: #a00;">
                        <i class="fas fa-trash"></i>
                    </button>
                </div>
                <div style="display: flex; gap: 4px; align-items: center; margin-bottom: 4px;">
                    <input type="text" class="ce-anim" value="${entry.animation ?? ""}" placeholder="Animation .webm path (blank = none)" style="flex: 1; height: 22px; font-size: 11px;">
                    <button type="button" class="ce-pick" data-type="video" data-target=".ce-anim" style="flex: 0 0 26px; height: 22px; padding: 0;"><i class="fas fa-file-import"></i></button>
                </div>
                <div style="display: flex; gap: 4px; align-items: center;">
                    <input type="text" class="ce-sound" value="${entry.sound ?? ""}" placeholder="Sound .mp3/.ogg path (blank = silent)" style="flex: 1; height: 22px; font-size: 11px;">
                    <button type="button" class="ce-pick" data-type="audio" data-target=".ce-sound" style="flex: 0 0 26px; height: 22px; padding: 0;"><i class="fas fa-file-import"></i></button>
                </div>
            </div>
        `).join("");
    };

    const readRowsFromDOM = (html) => {
        const result = [];
        html.find(".brian-entry-row").each((_, el) => {
            const row = $(el);
            const name = row.find(".ce-name").val().trim();
            if (!name) return;
            result.push({
                name,
                animation: row.find(".ce-anim").val().trim(),
                sound: row.find(".ce-sound").val().trim(),
                animation_count: row.find(".ce-count").val().trim() || "1-1",
                focus_target: row.find(".ce-focus").is(":checked")
            });
        });
        return result;
    };

    const d = new Dialog({
        title: "FFG Enhancements — Custom Attack Entries",
        content: `
            <div style="display: flex; flex-direction: column; height: 100%;">
                <div style="font-size: 12px; margin-bottom: 8px; flex: 0 0 auto;">
                    Matches any weapon whose name contains the keyword (case-insensitive) when no per-item flag is set.
                    Use <strong>Count = 1-0</strong> and a blank animation to suppress FFG animations for Automated Animations weapons.
                </div>
                <div style="display: flex; gap: 6px; margin-bottom: 8px; flex: 0 0 auto;">
                    <button type="button" id="ce-add-row" style="flex: 1;"><i class="fas fa-plus"></i> Add New Keyword Rule</button>
                    <button type="button" id="ce-seed-creatures" style="flex: 1;"><i class="fas fa-paw"></i> Add default Presets</button>
                </div>
                <div id="ce-rows-container" style="flex: 1 1 auto; min-height: 200px; max-height: none; overflow-y: auto; padding-right: 4px;">
                    ${renderRows(entries)}
                </div>
            </div>
        `,
        buttons: {
            save: {
                icon: '<i class="fas fa-save"></i>',
                label: "Save Rules",
                callback: async (html) => {
                    const updated = readRowsFromDOM(html);
                    await game.settings.set("ffg-star-wars-enhancements", "attack-animation-custom-entries", updated);
                    ui.notifications.info(`Saved ${updated.length} custom attack animation rule(s).`);
                }
            },
            cancel: {
                icon: '<i class="fas fa-times"></i>',
                label: "Cancel"
            }
        },
        default: "save",
        render: (html) => {
            const container = html.find("#ce-rows-container");

            const bindRowEvents = () => {
                container.find(".ce-delete").off("click").on("click", (e) => {
                    $(e.currentTarget).closest(".brian-entry-row").remove();
                });

                container.find(".ce-pick").off("click").on("click", (e) => {
                    e.preventDefault();
                    const btn = e.currentTarget;
                    const input = $(btn).closest("div").find(btn.dataset.target);
                    const FP = foundry.applications?.apps?.FilePicker?.implementation ?? FilePicker;
                    new FP({
                        type: btn.dataset.type,
                        current: input.val(),
                        callback: (path) => input.val(path)
                    }).render(true);
                });
            };

            bindRowEvents();

            html.find("#ce-add-row").on("click", () => {
                const current = readRowsFromDOM(html);
                current.push({ name: "", animation: "", sound: "", animation_count: "1-1", focus_target: false });
                container.html(renderRows(current));
                bindRowEvents();
                container.scrollTop(container[0].scrollHeight);
            });

            html.find("#ce-seed-creatures").on("click", () => {
                const current = readRowsFromDOM(html);
                for (const preset of DEFAULT_CUSTOM_ENTRIES) {
                    if (!current.some(e => e.name.toLowerCase() === preset.name.toLowerCase())) {
                        current.push(foundry.utils.deepClone(preset));
                    }
                }
                container.html(renderRows(current));
                bindRowEvents();
                ui.notifications.info("Added Bite/Teeth/Jaws/Mandibles & Claws/Talons presets (click Save Rules to apply).");
            });
        }
    }, {
        width: 650,
        height: 560,
        resizable: true
    });

    d.render(true);
}


// Force AA on at client level
Hooks.once("canvasReady", () => {
    if (!game.modules.get("autoanimations")?.active) return;

    setTimeout(async () => {
        try {
            if (game.settings.get("autoanimations", "killAllAnim") !== "on") {
                await game.settings.set("autoanimations", "killAllAnim", "on");
                console.log('brianhelpers | Auto-enabled Automated Animations (killAllAnim = "on")');
            }
        } catch (err) {
            console.warn("brianhelpers | Could not auto-enable Automated Animations:", err);
        }
    }, 1500);
});



// Syncs
/**
 * Finds the first CompendiumCollection matching a display label.
 * @param {string} label
 * @returns {CompendiumCollection|undefined}
 */
function getCompendiumByLabel(label) {
  return game.packs.find((p) => p.metadata.label === label);
}

const normalizeKey = (value = "") => String(value).trim().toLowerCase();

/**
 * Overwrites items in "Weapons" and "Gear" when an item with the same name and type
 * (case-insensitive) exists in "Brian SW Items".
 * @returns {Promise<{ weaponsUpdated: number, gearUpdated: number }>}
 */
async function syncBrianItemsToCompendiums() {
  const sourcePack = getCompendiumByLabel("Brian SW Items");
  const weaponsPack = getCompendiumByLabel("Weapons");
  const gearPack = getCompendiumByLabel("Gear");
  const speciesPack = getCompendiumByLabel("Species");

  if (!sourcePack) {
    ui.notifications.error('Compendium "Brian SW Items" not found.');
    return { weaponsUpdated: 0, gearUpdated: 0, speciesUpdated: 0 };
  }

  const targetPacks = [weaponsPack, gearPack, speciesPack].filter(Boolean);
  if (!targetPacks.length) {
    ui.notifications.warn('None of "Weapons", "Gear", or "Species" compendiums were found.');
    return { weaponsUpdated: 0, gearUpdated: 0, speciesUpdated: 0 };
  }

  const sourceDocs = await sourcePack.getDocuments();
  const sourceByNameAndType = new Map();
  const speciesSourceByNameAndType = new Map();

  for (const doc of sourceDocs) {
    const nameKey = normalizeKey(doc.name);
    const typeKey = normalizeKey(doc.type);
    const compositeKey = `${typeKey}::${nameKey}`;
    if (!nameKey) continue;

    // Check if the item lives inside a folder named "Species" (case-insensitive)
    const isInSpeciesFolder = normalizeKey(doc.folder?.name) === "species";

    if (isInSpeciesFolder) {
      if (!speciesSourceByNameAndType.has(compositeKey)) {
        speciesSourceByNameAndType.set(compositeKey, doc);
      }
    } else if (!sourceByNameAndType.has(compositeKey)) {
      sourceByNameAndType.set(compositeKey, doc);
    }
  }

  let weaponsUpdated = 0;
  let gearUpdated = 0;
  let speciesUpdated = 0;

  for (const pack of targetPacks) {
    const wasLocked = pack.locked;
    if (wasLocked) await pack.configure({ locked: false });

    const lookupMap = pack === speciesPack ? speciesSourceByNameAndType : sourceByNameAndType;

    try {
      const targetDocs = await pack.getDocuments();
      const updates = [];

      for (const existing of targetDocs) {
        const nameKey = normalizeKey(existing.name);
        const typeKey = normalizeKey(existing.type);
        const replacement = lookupMap.get(`${typeKey}::${nameKey}`);
        if (!replacement) continue;

        // Clone source data and preserve the existing compendium document _id
        const data = replacement.toObject();
        data._id = existing.id;
        delete data.folder;
        delete data.sort;

        updates.push(data);
      }

      if (updates.length) {
        await Item.updateDocuments(updates, { pack: pack.collection });
        if (pack === weaponsPack) weaponsUpdated = updates.length;
        if (pack === gearPack) gearUpdated = updates.length;
        if (pack === speciesPack) speciesUpdated = updates.length;
      }
    } finally {
      if (wasLocked) await pack.configure({ locked: true });
    }
  }

  ui.notifications.info(
    `Synced from "Brian SW Items": ${weaponsUpdated} in Weapons, ${gearUpdated} in Gear, ${speciesUpdated} in Species.`
  );
  return { weaponsUpdated, gearUpdated, speciesUpdated };
}

/**
 * Updates embedded items on all world actors and all actors in "Star Wars Adversaries"
 * to match items in "Weapons" and "Gear" by name and item type (case-insensitive).
 * @returns {Promise<{ worldItemsUpdated: number, adversaryItemsUpdated: number }>}
 */
async function updateActorsFromWeaponsAndGear() {
  const weaponsPack = getCompendiumByLabel("Weapons");
  const gearPack = getCompendiumByLabel("Gear");
  const speciesPack = getCompendiumByLabel("Species");
  const adversariesPack = getCompendiumByLabel("Star Wars Adversaries");

  const referenceByNameAndType = new Map();

  for (const pack of [weaponsPack, gearPack, speciesPack].filter(Boolean)) {
    const docs = await pack.getDocuments();
    for (const doc of docs) {
      const nameKey = normalizeKey(doc.name);
      const typeKey = normalizeKey(doc.type);
      const compositeKey = `${typeKey}::${nameKey}`;

      if (nameKey && !referenceByNameAndType.has(compositeKey)) {
        referenceByNameAndType.set(compositeKey, doc);
      }
    }
  }

  if (!referenceByNameAndType.size) {
    ui.notifications.warn('No reference items found in "Weapons", "Gear", or "Species".');
    return { worldItemsUpdated: 0, adversaryItemsUpdated: 0 };
  }

  /**
   * Helper that updates matching embedded items on a single Actor document.
   * @param {Actor} actor
   * @param {string|null} packCollection
   * @returns {Promise<number>}
   */
  async function updateSingleActorItems(actor, packCollection = null) {
    const itemUpdates = [];

    for (const ownedItem of actor.items) {
      const nameKey = normalizeKey(ownedItem.name);
      const typeKey = normalizeKey(ownedItem.type);
      const ref = referenceByNameAndType.get(`${typeKey}::${nameKey}`);
      if (!ref) continue;

      const freshData = ref.toObject();
      freshData._id = ownedItem.id;
      // Preserve owned-item state if needed (e.g., equipped/quantity), or overwrite fully:
      // Uncomment the next two lines if you want to keep existing quantity/equipped flags:
      // if ("quantity" in (ownedItem.system ?? {})) freshData.system.quantity = ownedItem.system.quantity;
      // if ("equipped" in (ownedItem.system ?? {})) freshData.system.equipped = ownedItem.system.equipped;

      itemUpdates.push(freshData);
    }

    if (!itemUpdates.length) return 0;

    await actor.updateEmbeddedDocuments("Item", itemUpdates, {
      pack: packCollection ?? undefined
    });
    return itemUpdates.length;
  }

  let worldItemsUpdated = 0;
  for (const actor of game.actors) {
    worldItemsUpdated += await updateSingleActorItems(actor, null);
  }

  let adversaryItemsUpdated = 0;
  if (adversariesPack) {
    const wasLocked = adversariesPack.locked;
    if (wasLocked) await adversariesPack.configure({ locked: false });

    try {
      const adversaries = await adversariesPack.getDocuments();
      for (const adversary of adversaries) {
        adversaryItemsUpdated += await updateSingleActorItems(
          adversary,
          adversariesPack.collection
        );
      }
    } finally {
      if (wasLocked) await adversariesPack.configure({ locked: true });
    }
  } else {
    ui.notifications.warn('Compendium "Star Wars Adversaries" not found.');
  }

  ui.notifications.info(
    `Updated actor items: ${worldItemsUpdated} on world actors, ${adversaryItemsUpdated} in Star Wars Adversaries.`
  );
  return { worldItemsUpdated, adversaryItemsUpdated };
}

/**
 * Imports Automated Animations rules from the module JSON file,
 * overwriting existing entries with matching labels so no duplicates are created.
 * @returns {Promise<{ imported: number }>}
 */
async function importAutomatedAnimationsSettings() {
  const AA_MODULE_ID = "autoanimations";
  const JSON_PATH = "modules/brianhelpers/settings/fvtt-AutomatedAnimations-starwarsffg.json";

  if (!game.modules.get(AA_MODULE_ID)?.active) {
    ui.notifications.warn("Automated Animations module is not active; skipping AA import.");
    return { imported: 0 };
  }

  let importData;
  try {
    const response = await fetch(JSON_PATH);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} (${response.statusText})`);
    }
    importData = await response.json();
  } catch (err) {
    console.error("Brian Helpers | Failed to load AA JSON:", err);
    ui.notifications.error(`Failed to load AA settings file: ${JSON_PATH}`);
    return { imported: 0 };
  }

  const aaCategories = ["melee", "range", "ontoken", "templatefx", "aura", "preset", "aefx"];
  const normalize = (v = "") => String(v).trim().toLowerCase();
  let importedCount = 0;

  for (const category of aaCategories) {
    const settingKey = `aaAutorec-${category}`;
    const incomingEntries = Array.isArray(importData[category]) ? importData[category] : null;
    if (!incomingEntries?.length) continue;

    // Build a map of existing entries keyed by normalized label (or id as fallback)
    const currentEntries = game.settings.get(AA_MODULE_ID, settingKey) ?? [];
    const mergedMap = new Map();

    for (const entry of currentEntries) {
      const key = normalize(entry.label) || entry.id;
      if (key) mergedMap.set(key, entry);
    }

    // Overwrite matching entries in-place, or add new ones (prevents duplicates)
    for (const entry of incomingEntries) {
      const key = normalize(entry.label) || entry.id;
      if (!key) continue;

      const existing = mergedMap.get(key);
      mergedMap.set(key, existing ? { ...entry, id: existing.id } : entry);
      importedCount++;
    }

    await game.settings.set(AA_MODULE_ID, settingKey, Array.from(mergedMap.values()));
  }

  ui.notifications.info(
    `Imported ${importedCount} Automated Animations entries (duplicates overwritten).`
  );
  return { imported: importedCount };
}

async function runModuleItemSync() {
  await syncBrianItemsToCompendiums();
  await updateActorsFromWeaponsAndGear();
  await importAutomatedAnimationsSettings();
}




// animation shooting helper

/**
 * Fires a randomized volley of ranged shots from sourceToken toward target(s),
 * driven by the latest matching Star Wars FFG roll card for the given item.
 *
 * @param {Item} item - The weapon/item document being fired.
 * @param {Object} [options] - Optional overrides and shot settings.
 * @param {Token} [options.sourceToken] - Firing token (defaults to first controlled token).
 * @param {Token|Token[]} [options.targetToken] - Target token or array of tokens (defaults to current user targets).
 * @param {string} [options.fireanimation] - Sequencer file/database path for the projectile/bolt.
 * @param {string} [options.firesound] - Audio file path played per shot.
 * @param {string|null} [options.impactanimation] - Sequencer database/file path for impact (null/empty to disable).
 * @param {string|null} [options.impactsound] - Audio file path for impact (null/empty for none).
 * @param {number} [options.rateOfFire=300] - Base delay in ms between shots.
 * @param {number} [options.maxShotsFired=6] - Maximum base shots in a single volley.
 * @param {number} [options.minSHotsFired=2] - Minimum base shots in a single volley (also supports minShotsFired).
 * @returns {Promise<void>}
 */
globalThis.fireShotVolley = async function fireShotVolley(item, options = {}) {
  if (!item) {
    ui.notifications.warn("fireShotVolley: Missing item.");
    return;
  }

  function resolveToken(raw) {
    if (!raw) return null;
    if (typeof raw === "string") {
      const doc = fromUuidSync(raw);
      return doc?.object ?? canvas.tokens.get(raw) ?? null;
    }
    if (raw.object) return raw.object; // TokenDocument -> Token placeable
    return raw;
  }

  const sourceToken = resolveToken(options.sourceToken) ?? canvas.tokens.controlled[0] ?? null;
  if (!sourceToken) {
    ui.notifications.warn("fireShotVolley: No sourceToken found or controlled.");
    return;
  }

  let rawTargets = [];
  if (Array.isArray(options.targetToken)) {
    rawTargets = options.targetToken;
  } else if (options.targetToken) {
    rawTargets = [options.targetToken];
  } else {
    rawTargets = Array.from(game.user.targets);
  }

  const targets = rawTargets.map(resolveToken).filter(Boolean);
  if (!targets.length) {
    ui.notifications.warn("fireShotVolley: No targetToken found or targeted.");
    return;
  }

  const fireanimation =
    options.fireanimation ??
    "modules/jb2a_patreon/Library/Generic/Weapon_Attacks/Ranged/LaserShot_01_Regular_Blue_30ft_1600x400.webm";
  const firesound =
    options.firesound ??
    "modules/brianhelpers/sounds/weapons/Heavy_Blaster_2A.ogg";
  const impactanimation =
    options.impactanimation !== undefined
      ? options.impactanimation
      : "jaamod.misc.welder_sparks";
  const impactsound = options.impactsound ?? null;

  const rateOfFire = Math.max(40, Number(options.rateOfFire ?? 200) || 200);
  const maxShotsFired = Math.max(1, Number(options.maxShotsFired ?? 6) || 6);
  const minShotsRaw = options.minSHotsFired ?? options.minShotsFired ?? 2;
  const minShotsFired = Math.max(1, Math.min(maxShotsFired, Number(minShotsRaw) || 2));

  const rollEval = await _evaluateLatestWeaponRollCardAsync(item);
  const isHit = rollEval.isHit;
  const successes = rollEval.successes;

  const baseShots = _randInt(minShotsFired, maxShotsFired);
  const minionQty = Number(sourceToken.actor?.system?.quantity?.value ?? 0);
  const extraMinionShots = minionQty > 1 ? _randInt(1, minionQty) : 0;
  const totalShots = baseShots + extraMinionShots;
  const isMultiMinion = minionQty > 1;

  function getTokenRect(tok) {
    const gridSize = canvas.grid?.size ?? 100;
    const b = tok?.bounds;
    const doc = tok?.document ?? tok ?? {};

    const w = b && Number.isFinite(b.width) && b.width > 0
      ? b.width
      : (Number(tok?.w) > 0 ? Number(tok.w) : (Number(doc.width) || 1) * gridSize);
    const h = b && Number.isFinite(b.height) && b.height > 0
      ? b.height
      : (Number(tok?.h) > 0 ? Number(tok.h) : (Number(doc.height) || 1) * gridSize);

    const x = b && Number.isFinite(b.x) ? b.x : (Number.isFinite(Number(tok?.x)) ? Number(tok.x) : (Number(doc.x) || 0));
    const y = b && Number.isFinite(b.y) ? b.y : (Number.isFinite(Number(tok?.y)) ? Number(tok.y) : (Number(doc.y) || 0));

    const cx = tok?.center && Number.isFinite(tok.center.x) ? tok.center.x : x + w / 2;
    const cy = tok?.center && Number.isFinite(tok.center.y) ? tok.center.y : y + h / 2;

    return { x, y, w, h, cx, cy };
  }

  function getOriginPoint(tok, spreadEnabled) {
    const rect = getTokenRect(tok);
    if (!spreadEnabled) return { x: rect.cx, y: rect.cy };

    const padX = rect.w * 0.18;
    const padY = rect.h * 0.18;
    const minX = rect.x + padX;
    const maxX = rect.x + rect.w - padX;
    const minY = rect.y + padY;
    const maxY = rect.y + rect.h - padY;

    if (maxX <= minX || maxY <= minY) return { x: rect.cx, y: rect.cy };
    return {
      x: _randFloat(minX, maxX),
      y: _randFloat(minY, maxY)
    };
  }

  // Returns { impact: { x, y }, stretch: { x, y } } so impacts stay inside the
  // buffered target box while the blaster bolt stretches far enough to reach the token
  function getHitDestinations(origin, tok) {
    const rect = getTokenRect(tok);
    const gridSize = canvas.grid?.size ?? 100;
    const dx = rect.cx - origin.x;
    const dy = rect.cy - origin.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const perpX = -uy;
    const perpY = ux;

    const padX = rect.w * 0.2;
    const padY = rect.h * 0.2;
    const minX = rect.x + padX;
    const maxX = rect.x + rect.w - padX;
    const minY = rect.y + padY;
    const maxY = rect.y + rect.h - padY;

    const rawX = rect.cx + perpX * _randFloat(-rect.h * 0.25, rect.h * 0.25);
    const rawY = rect.cy + perpY * _randFloat(-rect.w * 0.25, rect.w * 0.25);

    const hitX = (maxX > minX) ? Math.min(maxX, Math.max(minX, rawX)) : rect.cx;
    const hitY = (maxY > minY) ? Math.min(maxY, Math.max(minY, rawY)) : rect.cy;

    const sizeDim = Math.max(rect.w, rect.h);
    const stretchLead = gridSize * _randFloat(0.9, 1.4) + sizeDim * _randFloat(0.25, 0.45);

    return {
      impact: { x: hitX, y: hitY },
      stretch: { x: hitX + ux * stretchLead, y: hitY + uy * stretchLead }
    };
  }

  function getOvershootMissPoint(origin, tok) {
    const rect = getTokenRect(tok);
    const dx = rect.cx - origin.x;
    const dy = rect.cy - origin.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const perpX = -uy;
    const perpY = ux;

    const gridSize = canvas.grid?.size ?? 100;
    const halfDiag = Math.hypot(rect.w, rect.h) * 0.5;

    const pastTargetDist = (dist*1.4) + halfDiag + _randFloat(gridSize * 2.2, gridSize * 4.2);
    const lateralOffset = _randFloat(gridSize * 0.9, gridSize * 2.2) * (Math.random() < 0.5 ? -1 : 1);

    return {
      x: origin.x + ux * pastTargetDist + perpX * lateralOffset,
      y: origin.y + uy * pastTargetDist + perpY * lateralOffset
    };
  }

  function getFollowUpMissChance(successCount) {
    const clamped = Math.max(0, Number(successCount) || 0);
    return Math.max(0.06, 0.42 * Math.exp(-0.42 * clamped));
  }

  const seq = new Sequence();
  let elapsedDelay = 0;

  for (let shotIdx = 0; shotIdx < totalShots; shotIdx++) {
    const primaryTarget = targets[shotIdx % targets.length];
    const origin = getOriginPoint(sourceToken, isMultiMinion);

    let shotHits;
    if (!isHit) {
      shotHits = false;
    } else if (shotIdx === 0) {
      shotHits = true;
    } else {
      shotHits = Math.random() >= getFollowUpMissChance(successes);
    }

    const hitTargets = shotHits ? getHitDestinations(origin, primaryTarget) : null;
    const stretchDestination = shotHits
      ? hitTargets.stretch
      : getOvershootMissPoint(origin, primaryTarget);

    if (firesound) {
      seq
        .sound()
		.volume(0.65)
        .file(firesound)
        .delay(elapsedDelay);
    }

    seq
      .effect()
      .file(fireanimation)
      .atLocation(origin)
      .stretchTo(stretchDestination, { onlyX: true })
      .scale({ x: 1, y: 0.35 })
      .delay(elapsedDelay);

    if (shotHits && impactanimation) {
      const impactDelay = elapsedDelay + 100;
      seq
        .effect()
        .file(impactanimation)
        .atLocation(hitTargets.impact)
        .anchor(0.5)
		.scale(0.5)
        .rotateTowards(origin)
        .delay(impactDelay)
        .duration(1000)
        .fadeOut(150);

      if (impactsound) {
        seq
          .sound()
          .file(impactsound)
          .delay(impactDelay);
      }
    }

    const jitterFactor = _randFloat(0.75, 1.25);
    elapsedDelay += Math.max(40, Math.round(rateOfFire * jitterFactor));
  }

  await seq.play();
};

/**
 * Finds the most recent Star Wars FFG roll card matching the given item's ID and/or name,
 * and extracts hit/miss status and net success count.
 */
 async function _evaluateLatestWeaponRollCardAsync(item, { timeoutMs = 500, intervalMs = 50 } = {}) {
  const deadline = Date.now() + timeoutMs;

  while (true) {
    const res = _evaluateLatestWeaponRollCard(item);
    // If we found a matching card (messageId is not null), return right away
    if (res.messageId) return res;

    if (Date.now() >= deadline) return res;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

function _evaluateLatestWeaponRollCard(item) {
  const messages = Array.from(game.messages?.contents ?? []).slice().reverse();

  for (const msg of messages) {
    const msgLi = document.querySelector(
      `[data-message-id="${CSS.escape(msg.id)}"]`
    );
    const domContentHtml = msgLi?.querySelector(".message-content")?.innerHTML ?? "";
    const msgContent = String(msg.content ?? "");

    // Prefer DOM HTML when it contains the card markup, since msg.content can be "0" or empty
    const rawHtml = domContentHtml.includes("item-display") || domContentHtml.includes("dice-roll")
      ? domContentHtml
      : (msgContent.includes("item-display") || msgContent.includes("dice-roll")
          ? msgContent
          : (domContentHtml || msgContent));

    if (!rawHtml.includes("item-display") && !rawHtml.includes("dice-roll")) {
      continue;
    }

    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${rawHtml}</div>`, "text/html");
    const itemDisplay = doc.querySelector(".item-display");
    if (!itemDisplay) {
      continue;
    }

    const cardItemId = (itemDisplay.getAttribute("data-item-id") ?? "").trim();
    const cardItemName = (itemDisplay.querySelector(".item-name")?.textContent ?? "").trim();

    const idMatches = Boolean(cardItemId && item?.id && cardItemId === item.id);
    const nameMatches = Boolean(cardItemName && item?.name && cardItemName === item.name);

    // Require matching name, and if data-item-id is present on both, require matching ID too
    if (!nameMatches || (cardItemId && item?.id && !idMatches)) {
      continue;
    }

    const hasMissBanner = Boolean(doc.querySelector(".item-display .item-miss"));
    const liElements = Array.from(doc.querySelectorAll(".dice-result > ul > li"));
    const liTexts = liElements.map((el) => (el.textContent ?? "").trim());
    const joinedText = liTexts.join(" ").toLowerCase();

    const hasSuccessClass = liElements.some((el) => el.classList.contains("roll-success"));
    const hasFailureClass = liElements.some((el) => el.classList.contains("roll-failure"));

    let successes = 0;
    let failures = 0;

    for (const line of liTexts) {
      const successMatch = line.match(/^Successes?:\s*(-?\d+)/i);
      if (successMatch) {
        successes = Number(successMatch[1]) || 0;
      }

      const failureMatch = line.match(/^Failures?:\s*(-?\d+)/i);
      if (failureMatch) {
        failures = Number(failureMatch[1]) || 0;
      }
    }

    const explicitFailure =
      hasMissBanner ||
      hasFailureClass ||
      failures > 0 ||
      joinedText.includes("miss!") ||
      joinedText.includes("check failed") ||
      joinedText.includes("failed") ||
      joinedText.includes("unsuccessful");

    const isHit = explicitFailure
      ? false
      : hasSuccessClass || successes > 0;

    return { isHit, successes, failures, messageId: msg.id };
  }

  console.warn("[RollCardDebug] -> No matching card found! Falling back to isHit: false for:", item?.name);
  return { isHit: false, successes: 0, failures: 0, messageId: null };
}

function _randInt(min, max) {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

function _randFloat(min, max) {
  return min + Math.random() * (max - min);
}


// set anim on unconfigured blasters
Hooks.on("preCreateItem", (item, data, options, userId) => {
  // Only run for the user performing the creation
  if (userId !== game.user.id) return;

  // Allow world Items (Items sidebar) and Actor-embedded Items
  if (item?.parent && item.parent.documentName !== "Actor") return;

  const skillName = item.system?.skill?.value;
  if (skillName !== "Ranged: Light" && skillName !== "Ranged: Heavy") return;

  // Check if "blaster" appears anywhere in the item's name, system description, or keywords/tags
  const searchableText = [
    item.name ?? "",
    item.system?.description ?? "",
    item.system?.keywords ?? "",
    Array.isArray(item.system?.keywords) ? item.system.keywords.join(" ") : ""
  ]
    .join(" ")
    .toLowerCase();

  const hasBlasterKeyword = /\bblaster\b/i.test(searchableText);
  if (!hasBlasterKeyword) return;

  // Check if `animFile` already exists on the item or inside the enhancement flag
  const existingAnimBlock =
    item.flags?.["ffg-star-wars-enhancements"]?.["attack-animation"];
  const hasAnimFileKey =
    Object.prototype.hasOwnProperty.call(item.flags ?? {}, "animFile") ||
    Object.prototype.hasOwnProperty.call(existingAnimBlock ?? {}, "animFile");

  if (hasAnimFileKey) return;

  // Check if item has "Stun Setting Quality" in system.itemmodifier and no existing itemacro
  const modifiers = Array.isArray(item.system?.itemmodifier)
    ? item.system.itemmodifier
    : [];
  const hasStunSetting = modifiers.some(
    (mod) => (mod?.name ?? "").trim() === "Stun Setting Quality"
  );

  const existingItemacro = item.flags?.itemacro;
  const hasExistingMacro = Boolean(
    existingItemacro &&
      typeof existingItemacro === "object" &&
      (existingItemacro.macro?.command ||
        existingItemacro.command ||
        existingItemacro.name)
  );

  const updates = {
    "flags.brianhelpers": {
      overrideFFGAnim: true
    }
  };

  if (existingAnimBlock && typeof existingAnimBlock === "object") {
    updates["flags.ffg-star-wars-enhancements.attack-animation"] = {
      animation_file: existingAnimBlock.animation_file ?? "",
      sound_file: existingAnimBlock.sound_file ?? "",
      animation_count: existingAnimBlock.animation_count ?? "1-0",
      focus_target: existingAnimBlock.focus_target ?? false
    };
  } else {
    updates["flags.ffg-star-wars-enhancements.attack-animation"] = {
      animation_file: "",
      sound_file: "",
      animation_count: "1-0",
      focus_target: false
    };
  }

  if (hasStunSetting && !hasExistingMacro) {
    updates["flags.itemacro"] = {
      macro: {
        name: "Blaster setting",
        type: "script",
        scope: "global",
        command: `const targetItem = typeof item !== "undefined" ? item : null;\nif (!targetItem) return ui.notifications.warn("No target item found.");\n\nconst currentMode = targetItem.getFlag("world", "fireMode") ?? "blaster";\n\nconst setting = await foundry.applications.api.DialogV2.wait({\n  window: { title: \`\${targetItem.name}: Fire Mode\` },\n  content: \`<p>Select firing mode for <strong>\${targetItem.name}</strong>:</p>\`,\n  buttons: [\n    {\n      action: "stun",\n      label: "Stun",\n      icon: "fa-solid fa-bolt",\n      default: currentMode === "stun"\n    },\n    {\n      action: "blaster",\n      label: "Blaster",\n      icon: "fa-solid fa-fire",\n      default: currentMode !== "stun"\n    }\n  ],\n  rejectClose: false\n});\n\nif (!setting) return;\n\nawait targetItem.setFlag("world", "fireMode", setting);\nui.notifications.info(\`\${targetItem.name} set to \${setting.toUpperCase()} mode.\`);\n\n// Launch the starwarsffg Dice Pool dialog directly if a target is active\nif (game.user.targets.size > 0 && targetItem.actor) {\n  await game.ffg.DiceHelpers.rollItem(targetItem.id, targetItem.actor.id);\n}`,
        author: game.user?.id ?? "BhTBtMRQREdSZDGP",
        _id: null,
        img: "icons/svg/dice-target.svg",
        folder: null,
        sort: 0,
        ownership: {
          default: 0
        },
        flags: {},
        _stats: {
          coreVersion: "13.351",
          systemId: "starwarsffg",
          systemVersion: "2.0.4",
          lastModifiedBy: null,
          compendiumSource: null,
          duplicateSource: null,
          exportSource: null
        }
      }
    };
  }

  item.updateSource(updates);
});


globalThis.getGrenadeDestination = async function getGrenadeDestination({
  item,
  sourceToken,
  crosshairConfig = null,
  options = {}
} = {}) {
  if (!sourceToken) {
    ui.notifications.warn("Select a source token first.");
    return null;
  }

  const moduleId = options.moduleId ?? (typeof MODULE_ID !== "undefined" ? MODULE_ID : "brianhelpers");
  let autoCalcEnabled = true;
  try {
    autoCalcEnabled = Boolean(game.settings.get(moduleId, "autoCalcGrenadeDestination"));
  } catch (err) {
    console.warn(`[getGrenadeDestination] Could not read setting "${moduleId}.autoCalcGrenadeDestination":`, err);
  }
  const targetToken = game.user.targets?.first() ?? null;
  const shouldAutomate = autoCalcEnabled && !game.user.isGM && Boolean(targetToken);

  const originPt = sourceToken.center ?? {
    x: sourceToken.x + (sourceToken.w ?? canvas.grid.size) / 2,
    y: sourceToken.y + (sourceToken.h ?? canvas.grid.size) / 2
  };

  const gridSize = options.gridSize ?? canvas?.grid?.size ?? 100;

  if (!shouldAutomate) {
    const note = ui.notifications.info(
      "Set the location of the grenade depending on your roll and GM feedback",
      { permanent: true }
    );
    setTimeout(() => ui.notifications.remove(note), 45000);

    const activeCrosshairConfig = crosshairConfig ?? {
      icon: {
        texture: "SW-icons/thermaldetonator.png",
        borderVisible: false,
      },
      location: {
        obj: sourceToken,
        showRange: true,
        wallBehavior: Sequencer.Crosshair.PLACEMENT_RESTRICTIONS.LINE_OF_SIGHT,
        displayRangePoly: false,
        limitMaxRange: 14,
      },
    };

    const crosshairDest = await Sequencer.Crosshair.show(activeCrosshairConfig);
    ui.notifications.remove(note);

    if (!crosshairDest || crosshairDest.cancelled) {
      return {
        x: null,
        y: null,
        cancelled: true,
        automated: false,
        scattered: false,
        rollResult: null
      };
    }

    return {
      x: crosshairDest.x,
      y: crosshairDest.y,
      cancelled: false,
      automated: false,
      scattered: false,
      rollResult: null
    };
  }

  
  let tx;
  let ty;

  if (targetToken) {
    const tCenter = targetToken.center ?? {
      x: targetToken.x + (targetToken.w ?? gridSize) / 2,
      y: targetToken.y + (targetToken.h ?? gridSize) / 2
    };
    tx = tCenter.x;
    ty = tCenter.y;
  } else {
    const defaultGridDist = options.defaultAimGridUnits ?? 4;
    const distPx = defaultGridDist * gridSize;
    const angleRad = typeof sourceToken.document?.rotation === "number"
      ? (sourceToken.document.rotation - 90) * (Math.PI / 180)
      : 0;
    tx = originPt.x + Math.cos(angleRad) * distPx;
    ty = originPt.y + Math.sin(angleRad) * distPx;
  }

  const evalFn = globalThis._evaluateLatestWeaponRollCard ?? (typeof _evaluateLatestWeaponRollCard === "function" ? _evaluateLatestWeaponRollCard : null);
  const rollResult = evalFn
    ? evalFn(item)
    : { isHit: false, successes: 0, failures: 0, messageId: null };


  const minWallHeight = options.minWallHeight ?? 3;
  const wallPaddingPx = options.wallPaddingPx ?? Math.max(6, gridSize * 0.1);

  const clampToTallWalls = (x1, y1, x2, y2) => {
    const walls = canvas?.scene?.walls?.contents ?? [];
    const segDx = x2 - x1;
    const segDy = y2 - y1;
    const segLen = Math.hypot(segDx, segDy);
    if (!walls.length || segLen < 1e-4) {
      return { x: x2, y: y2, blocked: false, wallId: null };
    }

    const isTallEnough = (wallDoc) => {
      const wh = wallDoc.flags?.["wall-height"] ?? {};
      const rawTop = wh.top ?? wallDoc.top ?? null;
      const rawBottom = wh.bottom ?? wallDoc.bottom ?? null;
      const top = rawTop === null || rawTop === undefined || rawTop === "" ? null : Number(rawTop);
      const bottom = rawBottom === null || rawBottom === undefined || rawBottom === "" ? null : Number(rawBottom);

      if (top === null && bottom === null) return true;
      if (top !== null && Number.isFinite(top) && bottom !== null && Number.isFinite(bottom)) {
        return (top - bottom) >= minWallHeight;
      }
      if (top !== null && Number.isFinite(top)) {
        return top >= minWallHeight;
      }
      return true;
    };

    let bestT = 1;
    let hitWall = null;

    for (const wallDoc of walls) {
      if (wallDoc.door > 0 && wallDoc.ds === CONST.WALL_DOOR_STATES.OPEN) continue;
      if (!isTallEnough(wallDoc)) continue;

      const c = wallDoc.c;
      if (!Array.isArray(c) || c.length < 4) continue;

      const [x3, y3, x4, y4] = c;
      const sx = x4 - x3;
      const sy = y4 - y3;
      const denom = segDx * sy - segDy * sx;
      if (Math.abs(denom) < 1e-7) continue;

      const qpx = x3 - x1;
      const qpy = y3 - y1;
      const t = (qpx * sy - qpy * sx) / denom;
      const u = (qpx * segDy - qpy * segDx) / denom;

      if (t >= 0 && t <= bestT && u >= 0 && u <= 1) {
        bestT = t;
        hitWall = wallDoc;
      }
    }

    if (!hitWall) {
      return { x: x2, y: y2, blocked: false, wallId: null };
    }

    const backOff = Math.min(bestT, wallPaddingPx / segLen);
    const clampedT = Math.max(0, bestT - backOff);
    return {
      x: x1 + segDx * clampedT,
      y: y1 + segDy * clampedT,
      blocked: true,
      wallId: hitWall.id
    };
  };

  if (rollResult.isHit) {
    const hitClamped = clampToTallWalls(originPt.x, originPt.y, tx, ty);
    return {
      x: hitClamped.x,
      y: hitClamped.y,
      cancelled: false,
      automated: true,
      scattered: false,
      blockedByWall: hitClamped.blocked,
      blockingWallId: hitClamped.wallId,
      rollResult
    };
  }

  const failures = Math.max(0, Number(rollResult.failures) || 0);
  const baseScatterPx = (options.baseScatterGridUnits ?? 1.5) * gridSize;
  const perFailurePx = (options.perFailureScatterGridUnits ?? 0.6) * gridSize;
  const lateralSpreadRatio = options.lateralSpreadRatio ?? 0.65;

  let dirX = tx - originPt.x;
  let dirY = ty - originPt.y;
  const throwDist = Math.hypot(dirX, dirY);

  if (throwDist > 1e-4) {
    dirX /= throwDist;
    dirY /= throwDist;
  } else {
    const fallbackAngle = Math.random() * Math.PI * 2;
    dirX = Math.cos(fallbackAngle);
    dirY = Math.sin(fallbackAngle);
  }

  const perpX = -dirY;
  const perpY = dirX;

  // Higher failure counts guarantee a larger pullback fraction of the throw distance
  // e.g., 1 failure pulls back ~5-35%, 3 failures ~25-60%, 5 failures ~45-85% toward the attacker
  const minShortFraction = Math.min(0.65, Math.max(0, (failures - 1) * 0.12));
  const maxShortFraction = Math.min(0.9, 0.25 + failures * 0.13);
  const shortFraction = minShortFraction + Math.random() * (maxShortFraction - minShortFraction);
  const bias = -shortFraction;

  const scatterMagnitude = baseScatterPx + failures * perFailurePx;
  const radialOffset = throwDist > 1e-4
    ? -(throwDist * shortFraction)
    : -scatterMagnitude;

  const rawLateral = (Math.random() + Math.random()) - 1;
  const lateralOffset = rawLateral * scatterMagnitude * lateralSpreadRatio;

  const dx = dirX * radialOffset + perpX * lateralOffset;
  const dy = dirY * radialOffset + perpY * lateralOffset;

  const rawFinalX = tx + dx;
  const rawFinalY = ty + dy;
  const clamped = clampToTallWalls(originPt.x, originPt.y, rawFinalX, rawFinalY);

  console.log("[getGrenadeDestination Scatter]", {
    failures,
    bias,
    shortFraction,
    scatterMagnitude,
    radialOffset,
    lateralOffset,
    dx,
    dy,
    rawFinalX,
    rawFinalY,
    finalX: clamped.x,
    finalY: clamped.y,
    blockedByWall: clamped.blocked,
    blockingWallId: clamped.wallId
  });

  return {
    x: clamped.x,
    y: clamped.y,
    cancelled: false,
    automated: true,
    scattered: true,
    blockedByWall: clamped.blocked,
    blockingWallId: clamped.wallId,
    rollResult
  };
};
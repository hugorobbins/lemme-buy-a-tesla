(function bootstrapCalculator(globalScope) {
  const STORAGE_KEY = "ev-vs-petrol-calculator-state";
  const LITRES_PER_UK_GALLON = 4.54609;
  const KM_PER_MILE = 1.60934;
  const SALE_WINDOW_YEARS = 2 / 12;
  const CHART_COLORS = {
    surface: "#fcf8f0",
    border: "rgba(47, 54, 45, 0.14)",
    label: "#667067",
    body: "#495349",
    ink: "#202720",
    petrol: "#ad5f22",
    ev: "#117873",
    accent: "#335f89",
    petrolSoft: "#fff2e6",
    evSoft: "#eef9f7",
    accentSoft: "#eef4fb",
    neutralSoft: "#f4f1ea",
    noteStroke: "#d4c0ae",
    evNoteStroke: "#bfd9d3",
    accentStroke: "#c5d5ea",
    neutralStroke: "#d8d0c2",
  };

  const MIX_PRESETS = {
    "mostly-home": {
      homeOffPeakShare: 70,
      homeDayShare: 15,
      slowPublicShare: 5,
      superchargerShare: 5,
      fastPublicShare: 5,
    },
    mixed: {
      homeOffPeakShare: 45,
      homeDayShare: 20,
      slowPublicShare: 10,
      superchargerShare: 15,
      fastPublicShare: 10,
    },
    "road-trip-heavy": {
      homeOffPeakShare: 25,
      homeDayShare: 15,
      slowPublicShare: 10,
      superchargerShare: 20,
      fastPublicShare: 30,
    },
  };

  const MIX_TOLERANCE = 0.001;
  const valueAnimationTimers = new WeakMap();
  const defaultPreviewTimers = new WeakMap();
  const resetHistory = [];
  const MAX_RESET_HISTORY = 12;

  const defaults = {
    global: {
      ownershipYears: 5,
      annualMileage: 16000,
      useCommuteMileage: false,
      commuteRoundTripMiles: 55,
      commuteDaysPerWeek: 5,
      commuteWeeksPerYear: 47,
      extraAnnualMiles: 3000,
    },
    petrol: {
      purchasePrice: 8000,
      economyMpg: 45,
      fuelPrice: 1.5,
      annualMaintenance: 900,
      annualInsurance: 0,
      annualTax: 0,
      resaleValue: 0,
    },
    ev: {
      purchasePrice: 17000,
      efficiencyKwhPer100km: 16.4,
      annualMaintenance: 450,
      annualInsurance: 0,
      annualTax: 0,
      resaleValue: 0,
      isTesla: false,
      savedSuperchargerShare: 5,
      manualWeightedPrice: 0,
      homeOffPeakPrice: 0.08,
      homeOffPeakShare: 70,
      homeDayPrice: 0.27,
      homeDayShare: 15,
      slowPublicPrice: 0.4,
      slowPublicShare: 5,
      superchargerPrice: 0.59,
      superchargerShare: 0,
      fastPublicPrice: 0.79,
      fastPublicShare: 10,
    },
  };

  let state = loadState();

  function deepClone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function cloneDefaults() {
    return deepClone(defaults);
  }

  function mergeDeep(base, override) {
    const result = Array.isArray(base) ? [...base] : { ...base };

    Object.keys(override || {}).forEach((key) => {
      const baseValue = base[key];
      const overrideValue = override[key];

      if (
        baseValue &&
        overrideValue &&
        typeof baseValue === "object" &&
        typeof overrideValue === "object" &&
        !Array.isArray(baseValue)
      ) {
        result[key] = mergeDeep(baseValue, overrideValue);
      } else {
        result[key] = overrideValue;
      }
    });

    return result;
  }

  function loadState() {
    const fallback = cloneDefaults();

    if (typeof localStorage === "undefined") {
      return fallback;
    }

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return fallback;
      }

      const parsed = JSON.parse(raw);
      return migrateState(mergeDeep(fallback, parsed), parsed);
    } catch (error) {
      return fallback;
    }
  }

  function migrateState(currentState, rawState = currentState) {
    const migrated = mergeDeep(cloneDefaults(), currentState || {});
    const rawEvState = rawState && rawState.ev ? rawState.ev : {};
    const legacyEfficiency = toNumber(migrated.ev.efficiencyMiPerKwh);
    const hasNewEfficiency =
      Object.prototype.hasOwnProperty.call(rawEvState, "efficiencyKwhPer100km");

    if (!hasNewEfficiency && legacyEfficiency > 0) {
      migrated.ev.efficiencyKwhPer100km =
        (100 / KM_PER_MILE) / legacyEfficiency;
    }

    if (!Object.prototype.hasOwnProperty.call(rawEvState, "isTesla")) {
      migrated.ev.isTesla = toNumber(rawEvState.superchargerShare) > 0;
    }

    if (!Object.prototype.hasOwnProperty.call(rawEvState, "savedSuperchargerShare")) {
      migrated.ev.savedSuperchargerShare =
        toNumber(rawEvState.superchargerShare) > 0
          ? toNumber(rawEvState.superchargerShare)
          : toNumber(migrated.ev.savedSuperchargerShare);
    }

    if (!migrated.ev.isTesla && toNumber(migrated.ev.superchargerShare) > 0) {
      migrated.ev.savedSuperchargerShare = toNumber(migrated.ev.superchargerShare);
      migrated.ev.fastPublicShare =
        toNumber(migrated.ev.fastPublicShare) +
        toNumber(migrated.ev.superchargerShare);
      migrated.ev.superchargerShare = 0;
    }

    if ("efficiencyMiPerKwh" in migrated.ev) {
      delete migrated.ev.efficiencyMiPerKwh;
    }

    return migrated;
  }

  function saveState() {
    if (typeof localStorage === "undefined") {
      return;
    }

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      // Ignore storage failures and keep the calculator usable.
    }
  }

  function getValueByPath(target, path) {
    return path.split(".").reduce((value, key) => value[key], target);
  }

  function setValueByPath(target, path, nextValue) {
    const segments = path.split(".");
    const lastKey = segments.pop();
    const parent = segments.reduce((value, key) => value[key], target);
    parent[lastKey] = nextValue;
  }

  function toNumber(value) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : 0;
  }

  function deriveAnnualMileage(globalInputs) {
    const commuteMiles =
      toNumber(globalInputs.commuteRoundTripMiles) *
      toNumber(globalInputs.commuteDaysPerWeek) *
      toNumber(globalInputs.commuteWeeksPerYear);

    return commuteMiles + toNumber(globalInputs.extraAnnualMiles);
  }

  function getEffectiveAnnualMileage(globalInputs) {
    return globalInputs.useCommuteMileage
      ? deriveAnnualMileage(globalInputs)
      : Math.max(0, toNumber(globalInputs.annualMileage));
  }

  function normalizeTeslaSharesForCurrentMode(evInputs) {
    if (evInputs.isTesla) {
      return;
    }

    const hiddenTeslaShare = Math.max(0, toNumber(evInputs.superchargerShare));
    if (hiddenTeslaShare > 0) {
      evInputs.savedSuperchargerShare = hiddenTeslaShare;
      evInputs.fastPublicShare = toNumber(evInputs.fastPublicShare) + hiddenTeslaShare;
      evInputs.superchargerShare = 0;
    }
  }

  function setTeslaMode(enabled) {
    if (Boolean(state.ev.isTesla) === enabled) {
      return;
    }

    if (enabled) {
      let remainingTeslaShare = Math.max(
        0,
        toNumber(state.ev.savedSuperchargerShare)
      );

      const fastShare = toNumber(state.ev.fastPublicShare);
      const fromFast = Math.min(fastShare, remainingTeslaShare);
      state.ev.fastPublicShare = fastShare - fromFast;
      remainingTeslaShare -= fromFast;

      const slowShare = toNumber(state.ev.slowPublicShare);
      const fromSlow = Math.min(slowShare, remainingTeslaShare);
      state.ev.slowPublicShare = slowShare - fromSlow;
      remainingTeslaShare -= fromSlow;

      state.ev.superchargerShare =
        Math.max(0, toNumber(state.ev.savedSuperchargerShare)) - remainingTeslaShare;
      state.ev.isTesla = true;
      return;
    }

    state.ev.savedSuperchargerShare = Math.max(
      0,
      toNumber(state.ev.superchargerShare)
    );
    state.ev.fastPublicShare =
      toNumber(state.ev.fastPublicShare) + toNumber(state.ev.superchargerShare);
    state.ev.superchargerShare = 0;
    state.ev.isTesla = false;
  }

  function calculatePetrolCosts(petrolInputs, annualMileage, ownershipYears) {
    const mpg = Math.max(toNumber(petrolInputs.economyMpg), 0.0001);
    const litresUsed = (annualMileage / mpg) * LITRES_PER_UK_GALLON;
    const energyCost = litresUsed * toNumber(petrolInputs.fuelPrice);
    const annualRunningCost =
      energyCost +
      toNumber(petrolInputs.annualMaintenance) +
      toNumber(petrolInputs.annualInsurance) +
      toNumber(petrolInputs.annualTax);
    const totalCost =
      toNumber(petrolInputs.purchasePrice) +
      annualRunningCost * ownershipYears -
      toNumber(petrolInputs.resaleValue);

    return {
      litresUsed,
      energyCost,
      annualRunningCost,
      totalCost,
      costPerMile: annualMileage > 0 ? annualRunningCost / annualMileage : null,
    };
  }

  function calculateWeightedEvPrice(evInputs) {
    const activeShareKeys = evInputs.isTesla
      ? [
          "homeOffPeakShare",
          "homeDayShare",
          "slowPublicShare",
          "fastPublicShare",
          "superchargerShare",
        ]
      : [
          "homeOffPeakShare",
          "homeDayShare",
          "slowPublicShare",
          "fastPublicShare",
        ];
    const manualWeightedPrice = toNumber(evInputs.manualWeightedPrice);
    if (manualWeightedPrice > 0) {
      return {
        shareTotal: activeShareKeys.reduce(
          (total, key) => total + toNumber(evInputs[key]),
          0
        ),
        mixIsValid: true,
        isManualOverride: true,
        weightedPrice: manualWeightedPrice,
      };
    }

    const pricingRows = evInputs.isTesla
      ? [
          ["homeOffPeakPrice", "homeOffPeakShare"],
          ["homeDayPrice", "homeDayShare"],
          ["slowPublicPrice", "slowPublicShare"],
          ["fastPublicPrice", "fastPublicShare"],
          ["superchargerPrice", "superchargerShare"],
        ]
      : [
          ["homeOffPeakPrice", "homeOffPeakShare"],
          ["homeDayPrice", "homeDayShare"],
          ["slowPublicPrice", "slowPublicShare"],
          ["fastPublicPrice", "fastPublicShare"],
        ];

    const totals = pricingRows.reduce(
      (accumulator, [priceKey, shareKey]) => {
        const price = toNumber(evInputs[priceKey]);
        const share = toNumber(evInputs[shareKey]);
        accumulator.shareTotal += share;
        accumulator.weightedSpend += price * share;
        return accumulator;
      },
      { shareTotal: 0, weightedSpend: 0 }
    );

    const mixIsValid = Math.abs(totals.shareTotal - 100) < MIX_TOLERANCE;

    return {
      shareTotal: totals.shareTotal,
      mixIsValid,
      isManualOverride: false,
      weightedPrice: mixIsValid ? totals.weightedSpend / 100 : null,
    };
  }

  function calculateEvCosts(evInputs, annualMileage, ownershipYears) {
    const weighted = calculateWeightedEvPrice(evInputs);
    if (!weighted.mixIsValid) {
      return {
        energyUsed: null,
        energyCost: null,
        annualRunningCost: null,
        totalCost: null,
        weightedPrice: null,
        shareTotal: weighted.shareTotal,
        mixIsValid: false,
        isManualOverride: false,
        costPerMile: null,
      };
    }

    const efficiency = Math.max(toNumber(evInputs.efficiencyKwhPer100km), 0.0001);
    const annualKm = annualMileage * KM_PER_MILE;
    const energyUsed = (annualKm / 100) * efficiency;
    const energyCost = energyUsed * weighted.weightedPrice;
    const annualRunningCost =
      energyCost +
      toNumber(evInputs.annualMaintenance) +
      toNumber(evInputs.annualInsurance) +
      toNumber(evInputs.annualTax);
    const totalCost =
      toNumber(evInputs.purchasePrice) +
      annualRunningCost * ownershipYears -
      toNumber(evInputs.resaleValue);

    return {
      energyUsed,
      energyCost,
      annualRunningCost,
      totalCost,
      weightedPrice: weighted.weightedPrice,
      shareTotal: weighted.shareTotal,
      mixIsValid: true,
      isManualOverride: weighted.isManualOverride,
      costPerMile: annualMileage > 0 ? annualRunningCost / annualMileage : null,
    };
  }

  function buildCumulativeSeries(vehicleInputs, annualRunningCost, years) {
    const purchasePrice = toNumber(vehicleInputs.purchasePrice);
    const resaleValue = toNumber(vehicleInputs.resaleValue);
    const series = [];

    for (let year = 0; year < years; year += 1) {
      series.push({ year, total: purchasePrice + annualRunningCost * year });
    }

    if (resaleValue > 0) {
      const saleStartYear = Math.max(0, years - SALE_WINDOW_YEARS);
      const totalAtSaleStart = purchasePrice + annualRunningCost * saleStartYear;
      const totalAtSaleEnd =
        purchasePrice + annualRunningCost * years - resaleValue;

      series.push({ year: saleStartYear, total: totalAtSaleStart });
      series.push({ year: years, total: totalAtSaleEnd });
    } else {
      const endTotal = purchasePrice + annualRunningCost * years;
      series.push({ year: years, total: endTotal });
    }

    return series;
  }

  function getBreakEven(upfrontGap, annualSavings, annualMileage, ownershipYears) {
    if (upfrontGap <= 0 && annualSavings >= 0) {
      return {
        kind: "immediate",
        years: 0,
        miles: 0,
        withinHorizon: true,
      };
    }

    if (upfrontGap > 0 && annualSavings <= 0) {
      return {
        kind: "never",
        years: null,
        miles: null,
        withinHorizon: false,
      };
    }

    if (upfrontGap <= 0 && annualSavings < 0) {
      const years = Math.abs(upfrontGap / annualSavings);
      return {
        kind: "reversal",
        years,
        miles: years * annualMileage,
        withinHorizon: years <= ownershipYears,
      };
    }

    if (annualSavings === 0) {
      return {
        kind: "flat",
        years: null,
        miles: null,
        withinHorizon: false,
      };
    }

    const years = Math.max(0, upfrontGap / annualSavings);
    return {
      kind: "calculated",
      years,
      miles: years * annualMileage,
      withinHorizon: years <= ownershipYears,
    };
  }

  function buildComparison(currentState) {
    const ownershipYears = Math.max(
      1,
      Math.round(toNumber(currentState.global.ownershipYears))
    );
    const annualMileage = getEffectiveAnnualMileage(currentState.global);
    const derivedMileage = deriveAnnualMileage(currentState.global);
    const petrol = calculatePetrolCosts(
      currentState.petrol,
      annualMileage,
      ownershipYears
    );
    const ev = calculateEvCosts(currentState.ev, annualMileage, ownershipYears);
    const upfrontGap =
      toNumber(currentState.ev.purchasePrice) -
      toNumber(currentState.petrol.purchasePrice);
    const annualSavings = ev.mixIsValid
      ? petrol.annualRunningCost - ev.annualRunningCost
      : null;
    const netSavingsAtHorizon = ev.mixIsValid
      ? petrol.totalCost - ev.totalCost
      : null;
    const breakEven = ev.mixIsValid
      ? getBreakEven(upfrontGap, annualSavings, annualMileage, ownershipYears)
      : null;
    const winner = !ev.mixIsValid
      ? null
      : netSavingsAtHorizon > 0
      ? "ev"
      : netSavingsAtHorizon < 0
      ? "petrol"
      : "tie";

    return {
      ownershipYears,
      annualMileage,
      derivedMileage,
      winner,
      petrol: {
        ...petrol,
        series: buildCumulativeSeries(
          currentState.petrol,
          petrol.annualRunningCost,
          ownershipYears
        ),
      },
      ev: {
        ...ev,
        series: ev.mixIsValid
          ? buildCumulativeSeries(
              currentState.ev,
              ev.annualRunningCost,
              ownershipYears
            )
          : [],
      },
      comparison: {
        upfrontGap,
        annualSavings,
        netSavingsAtHorizon,
        breakEven,
      },
    };
  }

  function currency(value, digits = 0) {
    return new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency: "GBP",
      maximumFractionDigits: digits,
      minimumFractionDigits: digits,
    }).format(value);
  }

  function number(value, digits = 0) {
    return new Intl.NumberFormat("en-GB", {
      maximumFractionDigits: digits,
      minimumFractionDigits: digits,
    }).format(value);
  }

  function formatBreakEven(breakEven) {
    if (!breakEven) {
      return "Finish charging split";
    }

    if (breakEven.kind === "immediate") {
      return "Immediate";
    }

    if (breakEven.kind === "reversal") {
      return `Petrol/diesel catches up in ${number(breakEven.years, 1)} years`;
    }

    if (breakEven.kind === "never" || breakEven.kind === "flat") {
      return "No payback";
    }

    return `${number(breakEven.years, 1)} years / ${number(
      breakEven.miles,
      0
    )} miles`;
  }

  function formatUpfrontGap(upfrontGap) {
    if (upfrontGap > 0) {
      return `Electric car costs ${currency(upfrontGap)} more upfront`;
    }

    if (upfrontGap < 0) {
      return `Electric car is ${currency(Math.abs(upfrontGap))} cheaper upfront`;
    }

    return "Same upfront price";
  }

  function formatAnnualSavings(annualSavings) {
    if (annualSavings === null) {
      return "Finish charging split";
    }

    if (annualSavings > 0) {
      return `Electric car saves ${currency(annualSavings)}/year`;
    }

    if (annualSavings < 0) {
      return `Electric car costs ${currency(Math.abs(annualSavings))}/year more`;
    }

    return "Same running cost";
  }

  function formatEndValueSummary(value) {
    if (toNumber(value) > 0) {
      return `Sale value ${currency(value)}`;
    }

    return "No sale value";
  }

  function buildCostSummary(vehicleInputs) {
    return `Tax ${currency(toNumber(vehicleInputs.annualTax))}/yr · Ins ${currency(
      toNumber(vehicleInputs.annualInsurance)
    )}/yr · ${formatEndValueSummary(vehicleInputs.resaleValue)}`;
  }

  function buildEvSplitSummary(data) {
    const teslaState = state.ev.isTesla ? "Tesla on" : "Tesla off";
    if (data.ev.isManualOverride) {
      return `Manual avg ${currency(state.ev.manualWeightedPrice, 2)}/kWh · ${teslaState}`;
    }

    return `${number(data.ev.shareTotal, 0)}% total · ${teslaState}`;
  }

  function buildVerdict(data) {
    if (!data.ev.mixIsValid) {
      const deltaToValid = 100 - data.ev.shareTotal;
      const action =
        deltaToValid > 0
          ? `Add ${number(deltaToValid, 0)}% more to the charging split`
          : `Remove ${number(Math.abs(deltaToValid), 0)}% from the charging split`;

      return {
        winner: "Finish charging split",
        amount: "Electric-car comparison paused",
        reason: `${action} so the electric car charging split reaches 100%.`,
        panelClass: "winner-tie",
      };
    }

    const delta = data.comparison.netSavingsAtHorizon;
    const years = data.ownershipYears;
    const annualSavings = data.comparison.annualSavings;
    const breakEven = data.comparison.breakEven;

    if (delta > 0) {
      if (breakEven.kind === "immediate") {
        return {
          winner: "Electric car wins",
          amount: `${currency(delta)} cheaper overall`,
          reason:
            "It is cheaper to buy, cheaper to run, and still ahead after any sale value is applied.",
          panelClass: "winner-ev",
        };
      }

      if (breakEven.kind === "calculated" && breakEven.withinHorizon) {
        return {
          winner: "Electric car wins",
          amount: `${currency(delta)} cheaper overall`,
          reason: `It saves ${currency(
            annualSavings
          )}/year to run and pays back the higher buy-in within this ownership window.`,
          panelClass: "winner-ev",
        };
      }

      return {
        winner: "Electric car wins",
        amount: `${currency(delta)} cheaper overall`,
        reason: `It does not fully pay back within ${years} years, but lower running costs and sale value still leave the electric car ahead by the end.`,
        panelClass: "winner-ev",
      };
    }

    if (delta < 0) {
      if (annualSavings > 0) {
        return {
          winner: "Petrol/diesel car wins",
          amount: `${currency(Math.abs(delta))} cheaper overall`,
          reason: `The electric car saves ${currency(
            annualSavings
          )}/year to run, but that is still not enough to beat the petrol/diesel car over ${years} years.`,
          panelClass: "winner-petrol",
        };
      }

      return {
        winner: "Petrol/diesel car wins",
        amount: `${currency(Math.abs(delta))} cheaper overall`,
        reason: "Under these assumptions, the electric car does not recover its higher buy-in.",
        panelClass: "winner-petrol",
      };
    }

      return {
        winner: "It is a tie",
        amount: "Both cost the same overall",
        reason: "The purchase price, running costs and sale value assumptions are currently balanced.",
        panelClass: "winner-tie",
      };
  }

  function updateText(id, value) {
    const element = document.getElementById(id);
    if (element) {
      const previousValue = element.textContent;
      element.textContent = value;

      const shouldPulse =
        previousValue &&
        previousValue !== value &&
        (element.tagName === "STRONG" || element.id === "verdictAmount");

      if (
        shouldPulse &&
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        element.classList.remove("value-updated");
        void element.offsetWidth;
        element.classList.add("value-updated");

        const existingTimer = valueAnimationTimers.get(element);
        if (existingTimer) {
          clearTimeout(existingTimer);
        }

        const timer = window.setTimeout(() => {
          element.classList.remove("value-updated");
        }, 500);

        valueAnimationTimers.set(element, timer);
      }
    }
  }

  function updateVerdictPanel(panelClass) {
    const panel = document.getElementById("verdictPanel");
    if (!panel) {
      return;
    }

    panel.classList.remove("winner-ev", "winner-petrol", "winner-tie");
    panel.classList.add(panelClass);
  }

  function updateHtml(id, value) {
    const element = document.getElementById(id);
    if (element) {
      element.innerHTML = value;
    }
  }

  function updateUndoButton() {
    const button = document.getElementById("undoReset");
    if (!button) {
      return;
    }

    const hasHistory = resetHistory.length > 0;
    button.disabled = !hasHistory;
    button.setAttribute("aria-disabled", hasHistory ? "false" : "true");
  }

  function updateMileageMode(data) {
    const toggle = document.getElementById("commuteModeToggle");
    const annualMileageInput = document.getElementById("annualMileageInput");
    const annualMileageField = document.getElementById("annualMileageField");
    const commutePanel = document.getElementById("commutePanel");
    const useCommuteMileage = Boolean(state.global.useCommuteMileage);

    if (toggle) {
      toggle.checked = useCommuteMileage;
    }

    if (annualMileageInput) {
      annualMileageInput.disabled = useCommuteMileage;
      annualMileageInput.value = useCommuteMileage
        ? Math.round(data.derivedMileage)
        : toNumber(state.global.annualMileage);
    }

    if (annualMileageField) {
      annualMileageField.classList.toggle("is-derived", useCommuteMileage);
    }

    if (commutePanel) {
      commutePanel.hidden = !useCommuteMileage;
    }
  }

  function updateTeslaMode() {
    const toggle = document.getElementById("teslaModeToggle");
    const publicChargingRow = document.getElementById("publicChargingRow");
    const teslaShareField = document.getElementById("teslaShareField");
    const teslaShareInput = document.getElementById("teslaShareInput");
    const isTesla = Boolean(state.ev.isTesla);

    if (toggle) {
      toggle.checked = isTesla;
    }

    if (publicChargingRow) {
      publicChargingRow.classList.toggle("tesla-enabled", isTesla);
    }

    if (teslaShareField) {
      teslaShareField.setAttribute("aria-hidden", isTesla ? "false" : "true");
    }

    if (teslaShareInput) {
      teslaShareInput.disabled = !isTesla;
    }
  }

  function formatDefaultPreview(path, value) {
    if (path.endsWith("ownershipYears")) {
      return `Default: ${number(value, 0)} years`;
    }

    if (
      path.endsWith("purchasePrice") ||
      path.endsWith("annualMaintenance") ||
      path.endsWith("annualInsurance") ||
      path.endsWith("annualTax") ||
      path.endsWith("resaleValue")
    ) {
      return `Default: ${currency(value)}`;
    }

    if (path.endsWith("economyMpg")) {
      return `Default: ${number(value, 1)} UK mpg`;
    }

    if (path.endsWith("efficiencyKwhPer100km")) {
      return `Default: ${number(value, 1)} kWh/100km`;
    }

    if (path.endsWith("fuelPrice")) {
      return `Default: ${currency(value, 2)}/litre`;
    }

    if (path.endsWith("manualWeightedPrice") || path.includes("Price")) {
      return `Default: ${currency(value, 2)}/kWh`;
    }

    if (path.includes("Share")) {
      return `Default: ${number(value, 0)}%`;
    }

    if (path.includes("Mileage") || path.includes("Miles")) {
      return `Default: ${number(value, 0)} miles`;
    }

    return `Default: ${number(value, 0)}`;
  }

  function setupDefaultPreviews() {
    document.querySelectorAll(".field").forEach((field) => {
      const input = field.querySelector("input[data-path]");
      if (!input) {
        return;
      }

      field.dataset.defaultTooltip = formatDefaultPreview(
        input.dataset.path,
        getValueByPath(defaults, input.dataset.path)
      );

      field.addEventListener("mouseenter", () => {
        const timer = window.setTimeout(() => {
          field.classList.add("show-default-preview");
        }, 1000);

        defaultPreviewTimers.set(field, timer);
      });

      field.addEventListener("mouseleave", () => {
        const timer = defaultPreviewTimers.get(field);
        if (timer) {
          clearTimeout(timer);
        }
        field.classList.remove("show-default-preview");
      });

      field.addEventListener("focusin", () => {
        const timer = defaultPreviewTimers.get(field);
        if (timer) {
          clearTimeout(timer);
        }
        field.classList.remove("show-default-preview");
      });
    });
  }

  function pushResetHistory() {
    resetHistory.push(deepClone(state));

    if (resetHistory.length > MAX_RESET_HISTORY) {
      resetHistory.shift();
    }

    updateUndoButton();
  }

  function formatPendingValue(suffix = "") {
    return suffix ? `—${suffix}` : "—";
  }

  function formatMixStatus(mixTotal) {
    const delta = 100 - mixTotal;

    if (Math.abs(delta) < MIX_TOLERANCE) {
      return `Charging split totals ${number(mixTotal, 0)}%`;
    }

    if (delta > 0) {
      return `Charging split totals ${number(mixTotal, 0)}% • add ${number(
        delta,
        0
      )}% to reach 100%`;
    }

    return `Charging split totals ${number(mixTotal, 0)}% • remove ${number(
      Math.abs(delta),
      0
    )}% to reach 100%`;
  }

  function buildVerdictSupport(data) {
    if (!data.ev.mixIsValid) {
      return "Once the charging split reaches 100%, the electric car totals and payback will update.";
    }

    const upfrontGap = data.comparison.upfrontGap;
    const annualSavings = data.comparison.annualSavings;

    const upfrontLine =
      upfrontGap > 0
        ? `The electric car starts ${currency(upfrontGap)} higher to buy.`
        : upfrontGap < 0
        ? `The electric car starts ${currency(Math.abs(upfrontGap))} cheaper to buy.`
        : "Both cars start at the same price.";

    const runningLine =
      annualSavings > 0
        ? `It then saves ${currency(annualSavings)}/year to run.`
        : annualSavings < 0
        ? `It then costs ${currency(Math.abs(annualSavings))}/year more to run.`
        : "Their yearly running cost is currently the same.";

    return `${upfrontLine} ${runningLine}`;
  }

  function buildChartCaption(data) {
    if (!data.ev.mixIsValid) {
      return "Cumulative ownership cost over time for a petrol/diesel car and an electric car. The electric line appears once the charging split totals 100%.";
    }

    const horizon = `${data.ownershipYears} year${data.ownershipYears === 1 ? "" : "s"}`;
    const resaleParts = [];

    if (toNumber(state.petrol.resaleValue) > 0) {
      resaleParts.push("the petrol/diesel car sold at the end");
    }

    if (toNumber(state.ev.resaleValue) > 0) {
      resaleParts.push("the electric car sold at the end");
    }

    if (resaleParts.length === 0) {
      return `Cumulative ownership cost over ${horizon} for a petrol/diesel car and an electric car. Both are bought at year 0, with no sale value applied at the end.`;
    }

    if (resaleParts.length === 2) {
      return `Cumulative ownership cost over ${horizon} for a petrol/diesel car and an electric car. Both are bought at year 0, and both sale values are applied over the final two months before year ${data.ownershipYears}.`;
    }

    return `Cumulative ownership cost over ${horizon} for a petrol/diesel car and an electric car. Both are bought at year 0, with ${resaleParts[0]} applied over the final two months before year ${data.ownershipYears}.`;
  }

  function updatePresetButtons() {
    document.querySelectorAll("[data-mix-preset]").forEach((button) => {
      const preset = MIX_PRESETS[button.dataset.mixPreset];
      const expectedState = state.ev.isTesla
        ? preset
        : {
            ...preset,
            superchargerShare: 0,
            fastPublicShare:
              toNumber(preset.fastPublicShare) + toNumber(preset.superchargerShare),
          };
      const isActive = Object.entries(expectedState).every(
        ([key, value]) => toNumber(state.ev[key]) === value
      );
      button.classList.toggle("is-active", isActive);
    });
  }

  function render() {
    const data = buildComparison(state);
    const mixTotal = data.ev.shareTotal;
    const mixIsValid = data.ev.mixIsValid;
    const verdict = buildVerdict(data);
    const finalDelta = data.comparison.netSavingsAtHorizon;

    updateText("verdictLabel", `Best value over ${data.ownershipYears} years`);
    updateText("verdictWinner", verdict.winner);
    updateText("verdictAmount", verdict.amount);
    updateText("verdictReason", verdict.reason);
    updateText("verdictSupport", buildVerdictSupport(data));
    updateVerdictPanel(verdict.panelClass);
    updateText("horizonLabel", `By year ${data.ownershipYears}`);

    updateText("snapshotYears", `${data.ownershipYears} years`);
    updateText("snapshotMiles", `${number(data.annualMileage)} miles/year`);
    updateText("snapshotCommute", `${number(data.derivedMileage)} miles/year`);
    updateText(
      "snapshotCharge",
      mixIsValid
        ? data.ev.isManualOverride
          ? `${currency(data.ev.weightedPrice, 2)}/kWh manual`
          : `${currency(data.ev.weightedPrice, 2)}/kWh`
        : "Finish split"
    );

    updateText(
      "derivedMileageSummary",
      `${number(data.derivedMileage)} miles/year`
    );
    updateText(
      "petrolAdvancedSummary",
      buildCostSummary(state.petrol)
    );
    updateText("evSplitSummary", buildEvSplitSummary(data));
    updateText(
      "evAdvancedSummary",
      buildCostSummary(state.ev)
    );
    updateText(
      "chargingMixStatus",
      data.ev.isManualOverride
        ? "Using the manual average charging cost. The charging split below is ignored."
        : mixIsValid
        ? `${formatMixStatus(mixTotal)} • average cost ${currency(
            data.ev.weightedPrice,
            2
          )}/kWh`
        : formatMixStatus(mixTotal)
    );
    updateText(
      "weightedChargePrice",
      mixIsValid
        ? data.ev.isManualOverride
          ? `${currency(data.ev.weightedPrice, 2)}/kWh manual`
          : `${currency(data.ev.weightedPrice, 2)}/kWh`
        : "Finish split"
    );

    const mixStatus = document.getElementById("chargingMixStatus");
    if (mixStatus) {
      mixStatus.classList.toggle("invalid", !mixIsValid && !data.ev.isManualOverride);
    }

    updateText("petrolEnergyCost", currency(data.petrol.energyCost));
    updateText(
      "evEnergyCost",
      mixIsValid ? currency(data.ev.energyCost) : formatPendingValue()
    );
    updateText("petrolRunningCost", currency(data.petrol.annualRunningCost));
    updateText(
      "evRunningCost",
      mixIsValid ? currency(data.ev.annualRunningCost) : formatPendingValue()
    );
    updateText("petrolTotalCost", currency(data.petrol.totalCost));
    updateText(
      "evTotalCost",
      mixIsValid ? currency(data.ev.totalCost) : formatPendingValue()
    );
    updateText(
      "petrolCostPerMile",
      data.petrol.costPerMile === null
        ? formatPendingValue("/mile")
        : `${currency(data.petrol.costPerMile, 2)}/mile`
    );
    updateText(
      "evCostPerMile",
      mixIsValid && data.ev.costPerMile !== null
        ? `${currency(data.ev.costPerMile, 2)}/mile`
        : formatPendingValue("/mile")
    );
    updateText("upfrontGap", formatUpfrontGap(data.comparison.upfrontGap));
    updateText("annualSavings", formatAnnualSavings(data.comparison.annualSavings));
    updateText("breakEven", formatBreakEven(data.comparison.breakEven));

    if (!mixIsValid) {
      updateText("horizonDelta", "Finish charging split");
    } else if (finalDelta > 0) {
      updateText("horizonDelta", `Electric ahead by ${currency(finalDelta)}`);
    } else if (finalDelta < 0) {
      updateText("horizonDelta", `Petrol/diesel ahead by ${currency(Math.abs(finalDelta))}`);
    } else {
      updateText("horizonDelta", "Exactly even");
    }

    updateText(
      "chartSummary",
      buildChartCaption(data)
    );
    const mixNotice = document.getElementById("mixNotice");
    if (mixNotice) {
      if (mixIsValid) {
        if (data.ev.isManualOverride) {
          mixNotice.textContent =
            "Using the manual average charging cost. Set it back to £0.00 to use the detailed charging split again.";
          mixNotice.classList.remove("warning");
        } else {
          mixNotice.textContent = "";
          mixNotice.classList.remove("warning");
        }
      } else {
        mixNotice.textContent =
          "The electric car comparison is paused until the charging shares add up to exactly 100%.";
        mixNotice.classList.add("warning");
      }
    }

    updateMileageMode(data);
    updateTeslaMode();
    updatePresetButtons();
    updateUndoButton();
    drawChart(data);
    saveState();
  }

  function drawChart(data) {
    const chart = document.getElementById("costChart");
    if (!chart) {
      return;
    }

    if (!data.ev.mixIsValid) {
      chart.innerHTML = `
        <rect x="0" y="0" width="720" height="320" rx="20" fill="${CHART_COLORS.surface}" stroke="${CHART_COLORS.border}" />
        <text x="360" y="146" text-anchor="middle" fill="${CHART_COLORS.ink}" font-size="24" font-weight="700">Waiting for a valid charging mix</text>
        <text x="360" y="178" text-anchor="middle" fill="${CHART_COLORS.label}" font-size="14">Set the electric car charging percentages to 100% to draw the comparison.</text>
      `;
      return;
    }

    const allPoints = [...data.petrol.series, ...data.ev.series].map(
      (point) => point.total
    );
    const minY = Math.min(...allPoints);
    const maxY = Math.max(...allPoints);
    const width = 720;
    const height = 320;
    const padding = { top: 26, right: 30, bottom: 58, left: 94 };
    const innerWidth = width - padding.left - padding.right;
    const innerHeight = height - padding.top - padding.bottom;
    const years = data.ownershipYears;
    function getNiceMoneyStep(range) {
      if (range <= 10000) {
        return 2500;
      }
      if (range <= 20000) {
        return 5000;
      }
      if (range <= 50000) {
        return 10000;
      }
      return 25000;
    }

    const yStep = getNiceMoneyStep(maxY - minY);
    const yMin = Math.floor(minY / yStep) * yStep;
    const yMax = Math.ceil(maxY / yStep) * yStep;
    const yRange = Math.max(yMax - yMin, yStep);

    function scaleX(year) {
      const ratio = years === 0 ? 0 : year / years;
      return padding.left + ratio * innerWidth;
    }

    function scaleY(value) {
      return padding.top + ((yMax - value) / yRange) * innerHeight;
    }

    function pathFromSeries(series) {
      return series
        .map((point, index) => {
          const prefix = index === 0 ? "M" : "L";
          return `${prefix}${scaleX(point.year).toFixed(2)} ${scaleY(
            point.total
          ).toFixed(2)}`;
        })
        .join(" ");
    }

    const yTicks = Math.max(1, Math.round((yMax - yMin) / yStep));
    const gridMarkup = [];
    for (let index = 0; index <= yTicks; index += 1) {
      const value = yMin + yStep * index;
      const y = scaleY(value);
      gridMarkup.push(
        `<line x1="${padding.left}" y1="${y}" x2="${
          width - padding.right
        }" y2="${y}" stroke="rgba(39, 43, 38, 0.12)" stroke-width="1" />`
      );
      gridMarkup.push(
        `<text x="${padding.left - 12}" y="${y + 4}" text-anchor="end" fill="${CHART_COLORS.label}" font-size="12">${currency(
          value
        )}</text>`
      );
    }

    const yearMarkup = [];
    for (let year = 0; year <= years; year += 1) {
      const x = scaleX(year);
      yearMarkup.push(
        `<text x="${x}" y="${
          height - 24
        }" text-anchor="middle" fill="${CHART_COLORS.label}" font-size="12">${year}</text>`
      );
    }

    const petrolEnd = data.petrol.series[data.petrol.series.length - 1];
    const evEnd = data.ev.series[data.ev.series.length - 1];
    const petrolStart = data.petrol.series[0];
    const evStart = data.ev.series[0];

    chart.innerHTML = `
      <rect x="0" y="0" width="${width}" height="${height}" rx="20" fill="${CHART_COLORS.surface}" stroke="${CHART_COLORS.border}" />
      ${gridMarkup.join("")}
      ${yearMarkup.join("")}
      <text x="${width / 2}" y="${height - 8}" text-anchor="middle" fill="${CHART_COLORS.label}" font-size="12">Years</text>
      <text x="28" y="${padding.top + innerHeight / 2}" transform="rotate(-90 28 ${
        padding.top + innerHeight / 2
      })" text-anchor="middle" fill="${CHART_COLORS.label}" font-size="12">Total spent</text>
      <path d="${pathFromSeries(
        data.petrol.series
      )}" fill="none" stroke="${CHART_COLORS.petrol}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
      <path d="${pathFromSeries(
        data.ev.series
      )}" fill="none" stroke="${CHART_COLORS.ev}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
      <circle cx="${scaleX(petrolStart.year)}" cy="${scaleY(
        petrolStart.total
      )}" r="4.5" fill="${CHART_COLORS.petrol}" />
      <circle cx="${scaleX(evStart.year)}" cy="${scaleY(
        evStart.total
      )}" r="4.5" fill="${CHART_COLORS.ev}" />
      <circle cx="${scaleX(petrolEnd.year)}" cy="${scaleY(
        petrolEnd.total
      )}" r="4.5" fill="${CHART_COLORS.petrol}" />
      <circle cx="${scaleX(evEnd.year)}" cy="${scaleY(
        evEnd.total
      )}" r="4.5" fill="${CHART_COLORS.ev}" />
    `;
  }

  function openChartDialog() {
    const dialog = document.getElementById("chartDialog");
    if (!dialog) {
      return;
    }

    if (typeof dialog.showModal === "function") {
      dialog.showModal();
    } else {
      dialog.setAttribute("open", "open");
    }
  }

  function closeChartDialog() {
    const dialog = document.getElementById("chartDialog");
    if (!dialog) {
      return;
    }

    if (typeof dialog.close === "function") {
      dialog.close();
    } else {
      dialog.removeAttribute("open");
    }
  }

  function populateInputs() {
    document.querySelectorAll("[data-path]").forEach((input) => {
      input.value =
        input.dataset.path === "global.annualMileage" && state.global.useCommuteMileage
          ? Math.round(deriveAnnualMileage(state.global))
          : getValueByPath(state, input.dataset.path);
    });
  }

  function resetSection(sectionName) {
    if (!defaults[sectionName]) {
      return;
    }

    pushResetHistory();
    state[sectionName] = deepClone(defaults[sectionName]);
    populateInputs();
    render();
  }

  function undoReset() {
    const previousState = resetHistory.pop();
    if (!previousState) {
      updateUndoButton();
      return;
    }

    state = migrateState(previousState, previousState);
    populateInputs();
    render();
  }

  function applyMixPreset(presetName) {
    const preset = MIX_PRESETS[presetName];
    if (!preset) {
      return;
    }

    Object.entries(preset).forEach(([key, value]) => {
      state.ev[key] = value;
    });

    state.ev.savedSuperchargerShare = toNumber(state.ev.superchargerShare);
    normalizeTeslaSharesForCurrentMode(state.ev);

    populateInputs();
    render();
  }

  function handleInput(event) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }

    const path = target.dataset.path;
    if (!path) {
      return;
    }

    setValueByPath(state, path, toNumber(target.value));
    render();
  }

  function toggleCommuteMode(event) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }

    state.global.useCommuteMileage = target.checked;
    render();
  }

  function toggleTeslaMode(event) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }

    setTeslaMode(target.checked);
    populateInputs();
    render();
  }

  function init() {
    populateInputs();
    setupDefaultPreviews();
    document.addEventListener("input", handleInput);
    document
      .getElementById("commuteModeToggle")
      .addEventListener("change", toggleCommuteMode);
    document
      .getElementById("teslaModeToggle")
      .addEventListener("change", toggleTeslaMode);
    document
      .getElementById("undoReset")
      .addEventListener("click", undoReset);
    document.getElementById("openChart").addEventListener("click", openChartDialog);
    document
      .getElementById("closeChart")
      .addEventListener("click", closeChartDialog);
    const chartDialog = document.getElementById("chartDialog");
    if (chartDialog) {
      chartDialog.addEventListener("click", (event) => {
        if (event.target === chartDialog) {
          closeChartDialog();
        }
      });
    }

    document.querySelectorAll("[data-mix-preset]").forEach((button) => {
      button.addEventListener("click", () => {
        applyMixPreset(button.dataset.mixPreset);
      });
    });

    document.querySelectorAll("[data-reset-section]").forEach((button) => {
      button.addEventListener("click", () => {
        resetSection(button.dataset.resetSection);
      });
    });

    render();
  }

  const api = {
    defaults,
    deriveAnnualMileage,
    calculatePetrolCosts,
    calculateEvCosts,
    buildComparison,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }

  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", init);
  }

  globalScope.evVsPetrolCalculator = api;
})(typeof window !== "undefined" ? window : globalThis);

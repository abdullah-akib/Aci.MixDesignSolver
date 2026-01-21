
import { MixInputs, MixResult, MixStep, ConcreteType, ExposureCondition } from '../types';
import { 
  WATER_NON_AE, WATER_AE, MAX_AGG_SIZES, 
  WC_STRENGTH, CA_VOLUME_TABLE 
} from '../constants';

function lerp(x: number, x0: number, x1: number, y0: number, y1: number) {
  return y0 + (x - x0) * (y1 - y0) / (x1 - x0);
}

/**
 * Rounds a mix ratio component according to custom ACI 211.1 professional rules:
 * - If decimal is (0, 0.5], round up to .5
 * - If decimal is > 0.5, round up to next whole number
 */
function roundMixComponent(val: number): string {
  const rounded = Math.ceil(val * 2) / 2;
  // If it's a whole number, don't show .0
  return rounded % 1 === 0 ? rounded.toString() : rounded.toFixed(1);
}

export function calculateMix(inputs: MixInputs): MixResult {
  const steps: MixStep[] = [];
  const aggIndex = MAX_AGG_SIZES.indexOf(inputs.maxAggSize);
  
  // Step 1: Slump Selection
  steps.push({
    id: 1,
    title: "Choice of Slump",
    value: `${inputs.slumpMin}-${inputs.slumpMax} in`,
    calculation: `Manual Input based on structural type: ${inputs.slumpMin}-${inputs.slumpMax} in`
  });

  // Step 2: Agg Size
  steps.push({
    id: 2,
    title: "Maximum Aggregate Size",
    value: `${inputs.maxAggSize} in`,
    calculation: `Manual Input: ${inputs.maxAggSize} in`
  });

  // Common calculations for Water/Air
  const isAE = inputs.concreteType === ConcreteType.AIR_ENTRAINED;
  const slumpRange = inputs.slumpMax <= 2 ? '1-2' : (inputs.slumpMax <= 4 ? '3-4' : '6-7');
  let designWater = 0;
  let air = 0;

  if (isAE) {
    designWater = (WATER_AE as any)[slumpRange][aggIndex];
    air = (WATER_AE.air as any)[inputs.exposure][aggIndex];
  } else {
    designWater = (WATER_NON_AE as any)[slumpRange][aggIndex];
    air = WATER_NON_AE.air[aggIndex];
  }

  // Step 3: Mixing Water
  steps.push({
    id: 3,
    title: "Mixing Water Selection",
    value: `${designWater} lb/yd³`,
    calculation: `From ACI Table 3.1 for ${inputs.maxAggSize}" aggregate and ${slumpRange}" slump.`
  });

  // Step 4: Air Content
  steps.push({
    id: 4,
    title: "Air Content Selection",
    value: `${air}%`,
    calculation: `From ACI Table 3.1 for ${inputs.maxAggSize}" aggregate and ${inputs.exposure} exposure.`
  });

  // Step 5: W/C Ratio with Interpolation
  let wcStrength = 0;
  let wcCalcText = "";
  const strengths = WC_STRENGTH.psi;
  const ratios = isAE ? WC_STRENGTH.AE : WC_STRENGTH.NonAE;
  
  if (inputs.strength <= strengths[0]) {
    wcStrength = ratios[0];
    wcCalcText = `Target Strength matches or below table minimum (${strengths[0]} psi).\nw/c = ${wcStrength.toFixed(2)}`;
  } else if (inputs.strength >= strengths[strengths.length - 1]) {
    wcStrength = ratios[ratios.length - 1];
    wcCalcText = `Target Strength matches or above table maximum (${strengths[strengths.length - 1]} psi).\nw/c = ${wcStrength.toFixed(2)}`;
  } else {
    for (let i = 0; i < strengths.length - 1; i++) {
      if (inputs.strength >= strengths[i] && inputs.strength <= strengths[i+1]) {
        const x1 = strengths[i], x2 = strengths[i+1];
        const y1 = ratios[i], y2 = ratios[i+1];
        wcStrength = lerp(inputs.strength, x1, x2, y1, y2);
        wcCalcText = `Linear Interpolation for f'c = ${inputs.strength} psi:\n` + 
                     `y = y1 + [(x - x1) * (y2 - y1)] / (x2 - x1)\n` +
                     `y = ${y1} + [(${inputs.strength} - ${x1}) * (${y2} - ${y1})] / (${x2} - ${x1})\n` +
                     `Result: w/c = ${wcStrength.toFixed(2)}`;
        break;
      }
    }
  }

  let wcLimit = 1.0;
  if (inputs.exposure === ExposureCondition.SEVERE) wcLimit = 0.45;
  if (inputs.exposure === ExposureCondition.MODERATE) wcLimit = 0.50;
  const finalWC = Math.min(wcStrength, wcLimit);

  steps.push({
    id: 5,
    title: "Water-Cement Ratio Selection",
    value: `w/c = ${finalWC.toFixed(2)}`,
    calculation: `${wcCalcText}\nDurability Limit: ${wcLimit.toFixed(2)}\nSelected lower: ${finalWC.toFixed(2)}`
  });

  // Step 6: Cement Content
  const cement = designWater / finalWC;
  steps.push({
    id: 6,
    title: "Cement Content Calculation",
    value: `${cement.toFixed(1)} lb/yd³`,
    calculation: `Cement = Mixing Water / (w/c) = ${designWater} / ${finalWC.toFixed(2)}`
  });

  // Step 7: Coarse Aggregate Bulk Volume Selection (with specific interpolation)
  let volBulkCA = 0;
  let caInterpolationText = "";
  const fmCols = CA_VOLUME_TABLE.fm;
  const rowData = CA_VOLUME_TABLE.data[aggIndex];

  if (inputs.faFM <= fmCols[0]) {
    volBulkCA = rowData[0];
    caInterpolationText = `FM matches or below table minimum (${fmCols[0]}). Bulk Vol = ${volBulkCA.toFixed(3)}`;
  } else if (inputs.faFM >= fmCols[fmCols.length - 1]) {
    volBulkCA = rowData[rowData.length - 1];
    caInterpolationText = `FM matches or above table maximum (${fmCols[fmCols.length - 1]}). Bulk Vol = ${volBulkCA.toFixed(3)}`;
  } else {
    for (let j = 0; j < fmCols.length - 1; j++) {
      if (inputs.faFM >= fmCols[j] && inputs.faFM <= fmCols[j+1]) {
        const fm1 = fmCols[j], fm2 = fmCols[j+1];
        const y1 = rowData[j], y2 = rowData[j+1];
        volBulkCA = lerp(inputs.faFM, fm1, fm2, y1, y2);
        caInterpolationText = `Linear Interpolation for FM = ${inputs.faFM}:\n` +
                              `Value = Y1 + [(FM_input - FM1) * (Y2 - Y1)] / (FM2 - FM1)\n` +
                              `Value = ${y1} + [(${inputs.faFM} - ${fm1}) * (${y2} - ${y1})] / (${fm2} - ${fm1})\n` +
                              `Bulk Volume Result: ${volBulkCA.toFixed(3)} yd³/yd³`;
        break;
      }
    }
  }

  const weightCA_OD = volBulkCA * 27 * inputs.caDRUW;

  steps.push({
    id: 7,
    title: "Estimation of Coarse Aggregate Content",
    value: `${weightCA_OD.toFixed(1)} lb/yd³`,
    calculation: `Selected row for ${inputs.maxAggSize}" Agg.\n${caInterpolationText}\n` +
                 `Weight (OD) = Bulk Volume * 27 * DRUW = ${volBulkCA.toFixed(3)} * 27 * ${inputs.caDRUW}`
  });

  // Step 8: Fine Aggregate Oven Dry (OD) Weight (Absolute Volume Method)
  const volWater = designWater / 62.4;
  const volCement = cement / (inputs.cementSG * 62.4);
  const volAir = 27 * (air / 100);
  const volCAAbs = weightCA_OD / (inputs.caSG * 62.4);
  const volFA = 27 - (volWater + volCement + volAir + volCAAbs);
  const weightFA_OD = volFA * (inputs.faSG * 62.4);

  steps.push({
    id: 8,
    title: "Estimation of Fine Aggregate Content",
    value: `${weightFA_OD.toFixed(1)} lb/yd³`,
    calculation: `Absolute Volume Summation:\nWater: ${volWater.toFixed(3)} ft³, Cement: ${volCement.toFixed(3)} ft³, Air: ${volAir.toFixed(3)} ft³, CA: ${volCAAbs.toFixed(3)} ft³\n` +
                 `Fine Agg Volume = 27 - Total Volume = ${volFA.toFixed(3)} ft³\nWeight (OD) = Vol * SG * 62.4 = ${volFA.toFixed(3)} * ${inputs.faSG} * 62.4`
  });

  // Step 9: Stockpile Weights
  const mcFA_total_dec = (inputs.faAbsorption + inputs.faMoisture) / 100;
  const mcCA_total_dec = (inputs.caAbsorption + inputs.caMoisture) / 100;
  const weightFA_Stock = weightFA_OD * (1 + mcFA_total_dec);
  const weightCA_Stock = weightCA_OD * (1 + mcCA_total_dec);

  steps.push({
    id: 9,
    title: "Moisture-Corrected Stockpile Weights",
    value: `FA: ${weightFA_Stock.toFixed(1)} lb, CA: ${weightCA_Stock.toFixed(1)} lb`,
    calculation: `FA Stockpile = FA_OD * (1 + Absorption + Moisture) = ${weightFA_OD.toFixed(1)} * (1 + ${mcFA_total_dec.toFixed(3)})\n` +
                 `CA Stockpile = CA_OD * (1 + Absorption + Moisture) = ${weightCA_OD.toFixed(1)} * (1 + ${mcCA_total_dec.toFixed(3)})`
  });

  // Step 10: Moisture Adjustment for Water
  const faSurf_dec = inputs.faMoisture / 100;
  const caSurf_dec = inputs.caMoisture / 100;
  const faFreeWater = weightFA_OD * faSurf_dec;
  const caFreeWater = weightCA_OD * caSurf_dec;
  const finalWater = designWater - (faFreeWater + caFreeWater);

  steps.push({
    id: 10,
    title: "Adjusted Batch Water",
    value: `${finalWater.toFixed(1)} lb/yd³`,
    calculation: `Design Water: ${designWater} lb\n` +
                 `Free Water (FA) = ${faFreeWater.toFixed(1)} lb, Free Water (CA) = ${caFreeWater.toFixed(1)} lb\n` +
                 `Final Water = ${designWater} - (${faFreeWater.toFixed(1)} + ${caFreeWater.toFixed(1)})`
  });

  // Final Professional Mix Ratio calculation
  const faPart = weightFA_Stock / cement;
  const caPart = weightCA_Stock / cement;
  const mixRatio = `1 : ${roundMixComponent(faPart)} : ${roundMixComponent(caPart)}`;

  return {
    water: finalWater,
    cement: cement,
    coarseAgg: weightCA_Stock,
    fineAgg: weightFA_Stock,
    airContent: air,
    unitWeight: (finalWater + cement + weightCA_Stock + weightFA_Stock) / 27,
    mixRatio,
    steps
  };
}

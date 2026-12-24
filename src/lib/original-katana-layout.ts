// Patch defaults and field offsets observed in the MkII Tone Studio importer.
import { patchImageLayout, patchImageLength } from './patch-image.ts'
import type { PatchRegion } from './patch-image.ts'

const modulationDefaults =
  '001d01013223230032012332323c0032006400646400003232323200001e0b0a1e14141414141414' +
  '1414141400140d0114170114140e1400323232322d323c00281e2832321900003e640001183c0000' +
  '460118280000460064010c0000460700005000641818181818181818181818181818181818181818' +
  '181818180132321032323200462837000064001f28523200003c0046554132011e5500003c32463c' +
  '640032323200502d010032003264640100023250643264042b2e034b213003415032323232320132' +
  '2d323250640064640000323203103264320032006424326400'

const mkiiTslDefaults: Record<PatchRegion, string> = {
  PatchName: '4b4154414e41204d6b32202020202020',
  Patch_0:
    '000a323c32003228000032323232320001083c0a3232323232000100320001010564000032320505' +
    '323232070a0a0200000000140e0114170114140e141818181818181818181818',
  'Eq(2)': '000000140e0114170114140e141818181818181818181818',
  'Fx(1)': modulationDefaults,
  'Fx(2)': modulationDefaults,
  'Delay(1)': '00000310160a3264320064160a320310160a3228370100000000',
  'Delay(2)': '00000310160a3264320064160a320310160a3228370100000000',
  Patch_1:
    '00041d000a0e08082364006400000000000000640064640024326400640064640064010032320005' +
    '32000000000000006400000000000000000000000000000000000000000000000000000000000000' +
    '0000000000320000070132',
  Patch_2: '020000000a0b0e1d23241500270007080405030007080202020000000000020002000401',
  KnobAsgn: '00000000000000000000000000000000000000000000000000000000000000000000',
  ExpPedalAsgn: '00000000000000000000000000000000000000000000000000000000000000000000',
  ExpPedalAsgnMinMax:
    '00640000006400000064006400640064006400640064006400640064006400640064006400640064' +
    '0064006400640064006400640064000000640000006400640064006400640000006400640064',
  GafcExp1Asgn: '00000000000000000000000000000000000000000000000000000000000000000000',
  GafcExp1AsgnMinMax:
    '00640000006400000064006400640064006400640064006400640064006400640064006400640064' +
    '0064006400640064006400640064000000640000006400640064006400640000006400640064',
  GafcExp2Asgn: '00000000000000000000000000000000000000000000000000000000000000000000',
  GafcExp2AsgnMinMax:
    '00640000006400000064006400640064006400640064006400640064006400640064006400640064' +
    '0064006400640064006400640064000000640000006400640064006400640000006400640064',
  FsAsgn: '0001',
  Patch_Mk2V2: '000000180d0118180e18',
  'Contour(1)': '0032',
  'Contour(2)': '0032',
  'Contour(3)': '0032',
}

export function mkiiDefaultBytes(key: PatchRegion) {
  const encoded = mkiiTslDefaults[key]
  return Array.from({ length: encoded.length / 2 }, (_, index) =>
    Number.parseInt(encoded.slice(index * 2, index * 2 + 2), 16),
  )
}

/** Bytes other families lack keep these defaults, so captured tones still load on a MkII. */
export const mkiiDefaultImage = new Uint8Array(patchImageLength)
for (const { key, base } of patchImageLayout) mkiiDefaultImage.set(mkiiDefaultBytes(key), base)

// Each word is a field name in MkII byte order. A dash marks an unused byte.
export const originalAmpFields = `
  od_ds_on_off od_ds_type od_ds_drive od_ds_bottom od_ds_tone od_ds_solo_sw od_ds_solo_level
  od_ds_effect_level od_ds_direct_mix - - - - - - - - preamp_a_type preamp_a_gain -
  preamp_a_bass preamp_a_middle preamp_a_treble preamp_a_presence preamp_a_level preamp_a_bright
  - preamp_a_solo_sw preamp_a_solo_level - - - - - - - - - - - - - - - - - - - eq_on_off eq_type
  eq_low_cut eq_low_gain eq_low_mid_freq eq_low_mid_q eq_low_mid_gain eq_high_mid_freq
  eq_high_mid_q eq_high_mid_gain eq_high_gain eq_high_cut eq_level eq_geq_31hz eq_geq_62hz
  eq_geq_125hz eq_geq_250hz eq_geq_500hz eq_geq_1khz eq_geq_2khz eq_geq_4khz eq_geq_8khz
  eq_geq_16khz eq_geq_level
`
  .trim()
  .split(/\s+/)

export const originalEffectFields = `
  on_off fx_type t_wah_mode t_wah_polar t_wah_sens t_wah_freq t_wah_peak t_wah_direct_mix
  t_wah_effect_level auto_wah_mode auto_wah_freq auto_wah_peak auto_wah_rate auto_wah_depth
  auto_wah_direct_mix auto_wah_effect_level sub_wah_type sub_wah_pedal_pos sub_wah_pedal_min
  sub_wah_pedal_max sub_wah_effect_level sub_wah_direct_mix adv_comp_type adv_comp_sustain
  adv_comp_attack adv_comp_tone adv_comp_level limiter_type limiter_attack limiter_thresh
  limiter_ratio limiter_release limiter_level graphic_eq_31hz graphic_eq_62hz graphic_eq_125hz
  graphic_eq_250hz graphic_eq_500hz graphic_eq_1khz graphic_eq_2khz graphic_eq_4khz
  graphic_eq_8khz graphic_eq_16khz graphic_eq_level parametric_eq_low_cut parametric_eq_low_gain
  parametric_eq_low_mid_freq parametric_eq_low_mid_q parametric_eq_low_mid_gain
  parametric_eq_high_mid_freq parametric_eq_high_mid_q parametric_eq_high_mid_gain
  parametric_eq_high_gain parametric_eq_high_cut parametric_eq_level guitar_sim_type
  guitar_sim_low guitar_sim_high guitar_sim_level guitar_sim_body slow_gear_sens
  slow_gear_rise_time slow_gear_level wave_synth_wave wave_synth_cutoff wave_synth_reso
  wave_synth_filter_sens wave_synth_filter_decay wave_synth_filter_depth wave_synth_synth_level
  wave_synth_direct_mix octave_range octave_level octave_direct_mix pitch_shifter_voice
  pitch_shifter_ps1mode pitch_shifter_ps1pitch pitch_shifter_ps1fine pitch_shifter_ps1pre_dly_h
  pitch_shifter_ps1pre_dly_l pitch_shifter_ps1level pitch_shifter_ps2mode pitch_shifter_ps2pitch
  pitch_shifter_ps2fine pitch_shifter_ps2pre_dly_h pitch_shifter_ps2pre_dly_l
  pitch_shifter_ps2level pitch_shifter_ps1f_back pitch_shifter_direct_mix harmonist_voice
  harmonist_hr1harm harmonist_hr1pre_dly_h harmonist_hr1pre_dly_l harmonist_hr1level
  harmonist_hr2harm harmonist_hr2pre_dly_h harmonist_hr2pre_dly_l harmonist_hr2level
  harmonist_hr1f_back harmonist_direct_mix harmonist_hr1c harmonist_hr1db harmonist_hr1d
  harmonist_hr1eb harmonist_hr1e harmonist_hr1f harmonist_hr1f_s harmonist_hr1g harmonist_hr1ab
  harmonist_hr1a harmonist_hr1bb harmonist_hr1b harmonist_hr2c harmonist_hr2db harmonist_hr2d
  harmonist_hr2eb harmonist_hr2e harmonist_hr2f harmonist_hr2f_s harmonist_hr2g harmonist_hr2ab
  harmonist_hr2a harmonist_hr2bb harmonist_hr2b ac_processor_type ac_processor_bass
  ac_processor_middle ac_processor_middle_freq ac_processor_treble ac_processor_presence
  ac_processor_level phaser_type phaser_rate phaser_depth phaser_manual phaser_reso
  phaser_step_rate phaser_effect_level phaser_direct_mix flanger_rate flanger_depth
  flanger_manual flanger_reso - flanger_low_cut flanger_effect_level flanger_direct_mix
  tremolo_wave_shape tremolo_rate tremolo_depth tremolo_level - - rotary_rate_fast - -
  rotary_depth rotary_level uni_v_rate uni_v_depth uni_v_level slicer_pattern slicer_rate
  slicer_trigger_sens slicer_effect_level slicer_direct_mix vibrato_rate vibrato_depth - -
  vibrato_level ring_mod_mode ring_mod_freq ring_mod_effect_level ring_mod_direct_mix
  humanizer_mode humanizer_vowel1 humanizer_vowel2 humanizer_sens humanizer_rate humanizer_depth
  humanizer_manual humanizer_level 2x2_chorus_xover_freq 2x2_chorus_low_rate
  2x2_chorus_low_depth 2x2_chorus_low_pre_delay 2x2_chorus_low_level 2x2_chorus_high_rate
  2x2_chorus_high_depth 2x2_chorus_high_pre_delay 2x2_chorus_high_level 2x2_chorus_direct_level
  acsim_high acsim_body acsim_low - acsim_level phaser90e_script phaser90e_speed
  flanger117e_manual flanger117e_width flanger117e_speed flanger117e_regen wah95e_pedal_pos
  wah95e_pedal_min wah95e_pedal_max wah95e_effect_level wah95e_direct_mix dc30_selector
  dc30_input_volume dc30_chorus_intensity dc30_echo_repeat_rate_h dc30_echo_repeat_rate_l
  dc30_echo_intensity dc30_echo_volume dc30_tone dc30_output
`
  .trim()
  .split(/\s+/)

export const secondEffectUnmappedOffsets = [193, 194, 195, 197, 198, 199, 200, 201, 202, 203]

export const originalDelayFields = `
  on_off type delay_time_h delay_time_l f_back high_cut effect_level direct_mix tap_time - - - -
  - - - - - - mod_rate mod_depth vtg_lpf vtg_filter vtg_feedback_phase vtg_effect_phase
  vtg_mod_sw
`
  .trim()
  .split(/\s+/)

export const originalUtilityFields = `
  reverb_on_off reverb_type reverb_time reverb_pre_delay_h reverb_pre_delay_l reverb_low_cut
  reverb_high_cut reverb_density reverb_effect_level reverb_direct_mix - - - - - - - - - - - - -
  - - - - - - - - - - - send_return_on_off send_return_mode send_return_send_level
  send_return_return_level ns1_on_off ns1_threshold ns1_release - - - - - - - - master_key
`
  .trim()
  .split(/\s+/)

export const originalRoutingFields = `
  chain_ptn send_return_position eq_position - fxbox_asgn_fx1a_g fxbox_asgn_fx1a_r
  fxbox_asgn_fx1a_y fxbox_asgn_fx1b_g fxbox_asgn_fx1b_r fxbox_asgn_fx1b_y fxbox_asgn_fx2b_g
  fxbox_asgn_fx2b_r fxbox_asgn_fx2b_y fxbox_asgn_fx2a_g fxbox_asgn_fx2a_r fxbox_asgn_fx2a_y
  fxbox_asgn_fx3_g fxbox_asgn_fx3_r fxbox_asgn_fx3_y fxbox_asgn_fx3b_g fxbox_asgn_fx3b_r
  fxbox_asgn_fx3b_y fxbox_layer_fx3_g fxbox_layer_fx3_r fxbox_layer_fx3_y fxbox_sel_fx1a
  fxbox_sel_fx1b fxbox_sel_fx2b fxbox_sel_fx2a fxbox_sel_fx3 pedal_function_exp_pedal
  pedal_function_gafc_exp1 pedal_function_gafc_exp2
`
  .trim()
  .split(/\s+/)

export const originalAssignmentFields = `
  booster delay reverb chorus flanger phaser uni_v tremolo vibrato rotary ring_mod slow_gear
  slicer comp limiter t_wah auto_wah pedal_wah geq peq guitar_sim ac_guitar_sim ac_processor
  wave_synth octave pitch_shifter harmonist humanizer evh_phaser evh_flanger evh_wah dc30
`
  .trim()
  .split(/\s+/)

export const originalRangeFields = `
  booster_min booster_max delay_min_h delay_min_l delay_max_h delay_max_l reverb_min_h
  reverb_min_l reverb_max_h reverb_max_l chorus_min chorus_max flanger_min flanger_max
  phaser_min phaser_max uni_v_min uni_v_max tremolo_min tremolo_max vibrato_min vibrato_max
  rotary_min rotary_max ring_mod_min ring_mod_max slow_gear_min slow_gear_max slicer_min
  slicer_max comp_min comp_max limiter_min limiter_max t_wah_min t_wah_max auto_wah_min
  auto_wah_max pedal_wah_min pedal_wah_max geq_min geq_max peq_min peq_max guitar_sim_min
  guitar_sim_max ac_guitar_sim_min ac_guitar_sim_max ac_processor_min ac_processor_max
  wave_synth_min wave_synth_max octave_min octave_max pitch_shifter_min_h pitch_shifter_min_l
  pitch_shifter_max_h pitch_shifter_max_l harmonist_min_h harmonist_min_l harmonist_max_h
  harmonist_max_l humanizer_min humanizer_max evh_phaser_min evh_phaser_max evh_flanger_min
  evh_flanger_max evh_wah_min evh_wah_max dc30_min_h dc30_min_l dc30_max_h dc30_max_l
`
  .trim()
  .split(/\s+/)

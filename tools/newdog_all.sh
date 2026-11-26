#!/bin/sh
# Rejoue la fabrication de tous les clips v2 (adapter les chemins des vidéos). Usage : sh tools/newdog_all.sh
U=/mnt/user-data/uploads
cd "$(dirname "$0")/.."
python3 tools/newdog.py stand $U/a73959d2-GOLDEN_Debout_de_profil_respire_710237_Fn9.mp4
rm -f /tmp/nd/*_clean.npy
python3 tools/newdog.py loop  $U/f60a096a-Firefly_refais_la_en_faisant_attention_a_la_langue_elle_est_tres_mal_faite._fais_moi_une_langue_tres.mp4 --name stand_b --t0 20 --back 600 --loop 100-200
rm -f /tmp/nd/*_clean.npy
python3 tools/newdog.py gait  $U/c9f6ed33-GOLDEN_Marche_r_guli_re_en_ligne_237135_oHr.mp4 --name walk --t0 6 --t1 132 --feather 60
rm -f /tmp/nd/*_clean.npy
python3 tools/newdog.py gait  $U/04fd1823-GOLDEN_Trot_r_gulier._Boucle._le_192693_rPF.mp4 --name trot --lg 40 --s0 33
rm -f /tmp/nd/*_clean.npy
python3 tools/newdog.py gait  $U/828f76f4-GOLDEN_Course_joyeuse._Boucle._l_623009_hR7.mp4 --name run --t0 4 --t1 121 --feather 60 --feather_top 60
rm -f /tmp/nd/*_clean.npy
python3 tools/newdog.py trans $U/94d5b529-GOLDEN_De_la_marche___debout_il_540627_HyL.mp4 --name walk_stop --t0 2 --t1 112 --feather 60 --feather_top 60
rm -f /tmp/nd/*_clean.npy
python3 tools/newdog.py trans $U/e6b234b0-GOLDEN_Demi-tour_en_marchant_dr_81020_ey0.mp4 --name turn_walk --t0 2 --t1 106 --feather 60 --feather_top 60
rm -f /tmp/nd/*_clean.npy
python3 tools/newdog.py trans $U/67ce9943-GOLDENDebout___assis_profil._l_388137_Ajq.mp4 --name sit_down --t0 8 --t1 90 --feather 60 --feather_top 60 --calib :10
rm -f /tmp/nd/*_clean.npy
python3 tools/newdog.py loop  $U/18818a48-GOLDEN_Assis_de_profil_respire_499200_H06.mp4 --name sit --t0 50 --t1 193 --loop 70-130 --refclip sit_down --feather 60 --feather_top 60
rm -f /tmp/nd/*_clean.npy
python3 tools/newdog.py loop  $U/297d02e2-GOLDEN_Assis___debout._le_fond_d_828115_qYu.mp4 --name stand_c --t0 12 --t1 121 --loop 60-100 --feather 60 --feather_top 60
rm -f /tmp/nd/*_clean.npy
python3 tools/newdog.py trans $U/aa2dd1cd-GOLDEN_Demi-tour_sur_place_depui_432366_duz.mp4 --name turn_stand --t0 12 --t1 121 --feather 60 --feather_top 60 --calib :14
rm -f /tmp/nd/*_clean.npy
python3 tools/newdog.py gait  $U/c269284e-GOLDEN_De_debout___la_marche_d__555058_KDP.mp4 --name walk_b --t0 6 --t1 121 --feather 60 --feather_top 60
rm -f /tmp/nd/*_clean.npy
python3 tools/newdog.py trans $U/7c2fdcf6-GOLDEN_est_Debout_et_se_couche__790416_cli.mp4 --name lie_down --t0 8 --t1 110 --feather 60 --feather_top 60 --calib :10
rm -f /tmp/nd/*_clean.npy
python3 tools/newdog.py loop  $U/274203bf-GOLDEN_est_Debout_il_sallonge__880721_a9h.mp4 --name lie --t0 80 --t1 241 --loop 70-140 --refclip lie_down --feather 60 --feather_top 60
rm -f /tmp/nd/*_clean.npy
python3 tools/newdog.py trans $U/8f3bebb9-GOLDEN_est_Debout_il_sasseoir_e_189043_Nxv.mp4 --name sit_down_b --t0 10 --t1 60 --feather 60 --feather_top 60 --calib=-10: --ref sit_down --calib2=:8
cp /tmp/nd/sit_down_b_8f3bebb9_clean.npy /tmp/nd/get_up_8f3bebb9_clean.npy
python3 tools/newdog.py trans $U/8f3bebb9-GOLDEN_est_Debout_il_sasseoir_e_189043_Nxv.mp4 --name get_up --t0 82 --t1 142 --feather 60 --feather_top 60 --calib=:10 --ref sit_down --calib2=-12:
rm -f /tmp/nd/*_clean.npy
python3 tools/newdog.py trans $U/3f67bb0b-GOLDEN_est_Debout_il_sallonge__331624_iBl.mp4 --name lie_down_b --t0 86 --t1 142 --feather 60 --feather_top 60 --calib=-10: --ref lie_down --calib2=:8 --ref2 sit_down
cp /tmp/nd/lie_down_b_3f67bb0b_clean.npy /tmp/nd/lie_to_sleep_3f67bb0b_clean.npy; cp /tmp/nd/lie_down_b_3f67bb0b_clean.npy /tmp/nd/sleep_3f67bb0b_clean.npy
python3 tools/newdog.py trans $U/3f67bb0b-GOLDEN_est_Debout_il_sallonge__331624_iBl.mp4 --name lie_to_sleep --t0 150 --t1 190 --feather 60 --feather_top 60 --calib=:8 --ref lie_down
python3 tools/newdog.py loop $U/3f67bb0b-GOLDEN_est_Debout_il_sallonge__331624_iBl.mp4 --name sleep --t0 185 --t1 241 --loop 30-50 --refclip lie_to_sleep --feather 60 --feather_top 60
rm -f /tmp/nd/*_clean.npy
python3 tools/newdog.py trans $U/a7d43a38-GOLDEN__Au_d_butil_sallonge_pu_642764_Xt9.mp4 --name wake --t0 150 --t1 205 --feather 60 --feather_top 60 --calib=:6 --ref sleep --calib2=-10:
cp /tmp/nd/wake_a7d43a38_clean.npy /tmp/nd/sleep_c_a7d43a38_clean.npy
python3 tools/newdog.py loop $U/a7d43a38-GOLDEN__Au_d_butil_sallonge_pu_642764_Xt9.mp4 --name sleep_c --t0 90 --t1 152 --loop 24-50 --refclip sleep --feather 60 --feather_top 60
rm -f /tmp/nd/*_clean.npy
python3 tools/newdog.py trans $U/3a648317-GOLDEN__Sapproche_baisse_la_t__812859_fQR.mp4 --name eat_full --t0 0 --t1 241 --calib=190: --ref stand --feather 14
python3 tools/newdog.py trans $U/9c47f8f9-GOLDEN__Sapproche_Baisse_la_t__157870_OL7.mp4 --name drink_full --t0 0 --t1 193 --calib=150: --ref stand --feather 14
python3 tools/newdog.py loop $U/c7dcaab3-GOLDEN__il_re_oit_une_caresse_su_388061_fvV_2.mp4 --name pet --t0 26 --t1 110 --loop 36-80 --refclip stand --feather 14
python3 tools/newdog.py loop $U/478a3d1d-GOLDEN__il_sasseoit_puis_il_re_396602_CMG.mp4 --name pet_sit --t0 40 --t1 121 --loop 36-76 --refclip sit --feather 40 --feather_top 40
python3 tools/newdog.py gait $U/f4aa7506-GOLDEN__Renifle_le_sol_en_marcha_558805_7Nf.mp4 --name sniff --t0 38 --t1 121 --lg 23 --s0 23 --xf 0 --feather 60 --feather_top 60
python3 tools/newdog.py gait $U/d57b5bb5-GOLDEN__Marche_en_portant_une_ba_727979_4Pu.mp4 --name walk_carry --t0 24 --t1 100 --legs 1 --xf 3 --feather 60 --feather_top 60
python3 tools/newdog.py trans $U/268cf7f7-GOLDEN__Debout_de_profil_aboie__344927_DCc.mp4 --name bark_full --t0 0 --t1 121 --calib=:12 --ref stand --feather 14 --feather_top 14
FLOORFIX=1 python3 tools/newdog.py trans $U/0b5f072f-GOLDEN_R_v_rence_de_jeu_pattes__110481_4TD.mp4 --name play_bow --t0 22 --t1 121 --calib=:10 --ref stand --feather 14
FLOORFIX=1 python3 tools/newdog.py trans $U/14d70953-GOLDEN_Se_secoue._le_fond_doit_e_487999_cQ8.mp4 --name shake --t0 10 --t1 100 --calib=-20: --ref stand --feather 14 --feather_top 14
FLOORFIX=1 python3 tools/newdog.py trans $U/8d8402ff-GOLDEN_avance_en_marchant_il_en_580566_9Yj.mp4 --name lie_down_c --t0 118 --t1 193 --calib=-20: --ref lie --feather 14 --feather_top 14
python3 tools/newdog.py trans $U/3f93eb00-Je_veux_avoir_une_vid_o_tr_s_r_a_694340_cq0_1.mp4 --name turn_walk_c --t0 0 --t1 241 --calib=:12 --ref stand --feather 14
FLOORFIX=1 python3 tools/newdog.py trans $U/4d09b8d7-Je_veux_avoir_une_vid_o_tr_s_r_a_858872_Tlw_1.mp4 --name front_full --t0 0 --t1 125 --calib=:12 --ref stand --front 1 --k 1.167 --feather 14
BALL=1 FLOORFIX=1 python3 tools/newdog.py trans $U/3e5f320f-GOLDEN__Baisse_la_t_te_attrape__457714_LQq.mp4 --name pickup --t0 10 --t1 121 --calib=:14 --ref stand --feather 14
python3 tools/derive_v2.py
FLOORFIX=1 python3 tools/newdog.py trans $U/4d09b8d7-Je_veux_avoir_une_vid_o_tr_s_r_a_858872_Tlw_1.mp4 --name front_turn_full --t0 92 --t1 200 --calib=:10 --ref stand --front 1 --k 1.167 --feather 14
FLOORFIX=1 python3 tools/newdog.py trans $U/90034d1c-Je_veux_avoir_une_vid_o_tr_s_r_a_771450_icZ_1.mp4 --name front_bark_full --t0 90 --t1 241 --calib=10: --ref front_sit --front 1 --feather 14
python3 tools/derive_v2.py
python3 tools/lightfix.py
python3 tools/edgefix.py

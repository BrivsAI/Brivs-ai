#!/usr/bin/env bash
set -euo pipefail

OUT_DIR=".playwright-cli/promo"
WORK="$OUT_DIR/work"
FINAL=".aistudio/artifacts/computer_use/brivs-ai-promo-1080x1920.mp4"
rm -rf "$WORK"
mkdir -p "$WORK" ".aistudio/artifacts/computer_use"

FONT_BOLD="/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"
FONT_MONO="/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-SemiBold.ttf"
FONT_REG="/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf"

# Render crisp 220x220 brand emblem from real BrivsLogo SVG
cp "$OUT_DIR/logo_220.png" "$WORK/logo_220.png"

# Helper: compose a clean 1080x1920 PNG plate (card + subtle hairline + top label + bottom action caption)
make_plate() {
  local id="$1"
  local src="$2"
  local crop="$3"       # e.g. 640x660+254+108 or FULL
  local max_w="$4"      # e.g. 1000
  local max_h="$5"      # e.g. 1220
  local kicker="$6"     # small uppercase mono label
  local caption="$7"    # short bold action caption
  local sub="$8"        # subtle helper text below caption (can be empty)

  local cropped="$WORK/${id}_crop.png"
  if [[ "$crop" == "FULL" ]]; then
    cp "$src" "$cropped"
  else
    convert "$src" -crop "$crop" +repage "$cropped"
  fi

  # Resize cleanly preserving aspect ratio, sharpen slightly for phone legibility
  convert "$cropped" -filter Lanczos -resize "${max_w}x${max_h}" -unsharp 0x0.6+0.7+0.02 \
    -bordercolor "#1e293b" -border 2 "$WORK/${id}_card.png"

  local card_w card_h
  read -r card_w card_h < <(identify -format "%w %h\n" "$WORK/${id}_card.png")
  local pos_x=$(( (1080 - card_w) / 2 ))
  # Center card gracefully in visual hero zone (y=195..1485)
  local zone_top=195
  local zone_h=1290
  local pos_y=$(( zone_top + (zone_h - card_h) / 2 ))

  convert -size 1080x1920 xc:"#0b1220" \
    -fill "#111b2e" -draw "roundrectangle 0,0 1080,1920 0,0" \
    -fill "#0b1220" -draw "rectangle 0,0 1080,1920" \
    "$WORK/${id}_card.png" -geometry "+${pos_x}+${pos_y}" -composite \
    -gravity North -font "$FONT_MONO" -pointsize 24 -fill "#60a5fa" -annotate +0+98 "$kicker" \
    -gravity North -font "$FONT_REG" -pointsize 21 -fill "#64748b" -annotate +0+136 "BRIVS AI  ·  brivs-ai.onrender.com" \
    -gravity South -font "$FONT_BOLD" -pointsize 64 -fill "#f8fafc" -annotate +0+255 "$caption" \
    -gravity South -font "$FONT_REG" -pointsize 28 -fill "#94a3b8" -annotate +0+196 "$sub" \
    "$WORK/${id}_plate.png"
}

# Build all real-screen plates (100% real captures from https://brivs-ai.onrender.com)
# 0.0-1.7s: Home vertical
make_plate "s01a" "$OUT_DIR/s01_home_vertical.png" "1080x1540+0+0" 920 1240 "BRIVS AI" "Open BRIVS AI" "One workspace for charts, tools & workflows"
# 1.7-3.0s: Enter Market Workspace
make_plate "s01b" "$OUT_DIR/s02a_chart_1d.png" "1024x744+256+56" 1012 1100 "STEP 1" "Go to Market Workspace" "Live prices, charts & 8 companion labs"
# 3.0-5.2s: Centerpiece SPY 1D live chart
make_plate "s02a" "$OUT_DIR/s02a_chart_1d.png" "620x655+256+110" 1012 1230 "MARKET TERMINAL" "View a live chart" "SPY · Daily candles, SMA, RSI & MACD"
# 5.2-7.4s: Switch timeframe to 1H
make_plate "s02b" "$OUT_DIR/s02b_chart_1h.png" "620x655+256+110" 1012 1230 "MARKET TERMINAL" "Compare timeframes" "Switched SPY from 1D to 1H intraday"
# 7.4-8.6s: Indicators popover open
make_plate "s02c" "$OUT_DIR/s02c_indicators_menu.png" "620x655+256+110" 1012 1230 "INDICATORS" "Add indicators" "Toggle & adjust SMA, EMA, Bollinger, RSI & MACD"
# 8.6-9.8s: Bollinger Bands enabled
make_plate "s02d" "$OUT_DIR/s02d_chart_bb.png" "620x655+256+110" 1012 1230 "INDICATORS" "Add indicators" "Bollinger Bands (20) live on SPY · 1H"
# 9.8-12.0s: Expand to Fullscreen (keep Exit Fullscreen + candles + support tags visible!)
make_plate "s02f" "$OUT_DIR/s02f_fullscreen.png" "1080x800+200+0" 1020 1200 "FULLSCREEN" "Expand to fullscreen" "Auto support levels & Escape-key exit"
# 12.0-15.0s: Ask about the chart (question visible!)
make_plate "s03a" "$OUT_DIR/s03_ask_tall.png" "386x460+881+192" 980 1200 "CHART ANALYST" "Ask about the chart" "SPY · 1H sent automatically with no retyping"
# 15.0-21.0s: Real unclipped response (wait trimmed, full readable metrics!)
make_plate "s03b" "$OUT_DIR/s03_reply_unclipped.png" "FULL" 880 1270 "LIVE READOUT" "Read exact chart data" "Exact candles, RSI, MACD & support levels"
# 21.0-23.0s: Other tool 1 - Live Scanner
make_plate "s04a" "$OUT_DIR/s04b_scanner.png" "1016x560+256+230" 1012 1100 "MORE TOOLS" "Scan live markets" "Multi-ticker momentum & structure table"
# 23.0-25.0s: Other tool 2 - Backtest Lab
make_plate "s04b" "$OUT_DIR/s04a_backtest.png" "1016x560+256+230" 1012 1100 "MORE TOOLS" "Test trade rules" "Simulated equity curve with stop & target"
# 25.0-27.0s: Other tool 3 - Money & Tools
make_plate "s04c" "$OUT_DIR/s04c_money_tools.png" "1016x590+256+195" 1012 1100 "MORE TOOLS" "Invoice & pricing tools" "Instant client quotes & margin calculators"

# End card (27.0-30.0s): clean BRIVS AI logo mark + name + website URL
convert -size 1080x1920 xc:"#0b1220" \
  "$WORK/logo_220.png" -gravity Center -geometry +0-145 -composite \
  -gravity Center -font "$FONT_BOLD" -pointsize 96 -fill "#f8fafc" -annotate +0+65 "BRIVS AI" \
  -gravity Center -font "$FONT_MONO" -pointsize 40 -fill "#60a5fa" -annotate +0+175 "brivs-ai.onrender.com" \
  -gravity Center -font "$FONT_REG" -pointsize 28 -fill "#94a3b8" -annotate +0+265 "Market Workspace  ·  Tools  ·  Workflows" \
  "$WORK/s05_end_plate.png"

# Helper: animate one plate into a smooth 30fps MP4 clip with subtle zoom (no jitter!)
# Total exact duration across all clips: 1.7 + 1.3 + 2.2 + 2.2 + 1.2 + 1.2 + 2.2 + 3.0 + 6.0 + 2.0 + 2.0 + 2.0 + 3.0 = 30.0s
render_clip() {
  local id="$1"
  local plate="$2"
  local frames="$3"     # 30fps
  local z_start="$4"
  local z_end="$5"
  local step
  step=$(awk -v zs="$z_start" -v ze="$z_end" -v f="$frames" 'BEGIN { printf "%.6f", (ze - zs) / (f > 1 ? f - 1 : 1) }')

  ffmpeg -y -hide_banner -loglevel error \
    -loop 1 -i "$plate" \
    -vf "scale=2160:3840:flags=lanczos,zoompan=z='${z_start}+${step}*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=30,format=yuv420p" \
    -frames:v "$frames" -r 30 -c:v libx264 -preset medium -crf 17 -pix_fmt yuv420p \
    "$WORK/${id}.mp4"
}

render_clip "c01a" "$WORK/s01a_plate.png" 51  "1.000" "1.030"   # 0.0 - 1.7s
render_clip "c01b" "$WORK/s01b_plate.png" 39  "1.000" "1.035"   # 1.7 - 3.0s
render_clip "c02a" "$WORK/s02a_plate.png" 66  "1.000" "1.040"   # 3.0 - 5.2s
render_clip "c02b" "$WORK/s02b_plate.png" 66  "1.000" "1.040"   # 5.2 - 7.4s
render_clip "c02c" "$WORK/s02c_plate.png" 36  "1.000" "1.028"   # 7.4 - 8.6s
render_clip "c02d" "$WORK/s02d_plate.png" 36  "1.000" "1.032"   # 8.6 - 9.8s
render_clip "c02f" "$WORK/s02f_plate.png" 66  "1.000" "1.045"   # 9.8 - 12.0s
render_clip "c03a" "$WORK/s03a_plate.png" 90  "1.000" "1.035"   # 12.0 - 15.0s
render_clip "c03b" "$WORK/s03b_plate.png" 180 "1.000" "1.040"   # 15.0 - 21.0s
render_clip "c04a" "$WORK/s04a_plate.png" 60  "1.000" "1.035"   # 21.0 - 23.0s
render_clip "c04b" "$WORK/s04b_plate.png" 60  "1.000" "1.035"   # 23.0 - 25.0s
render_clip "c04c" "$WORK/s04c_plate.png" 60  "1.000" "1.035"   # 25.0 - 27.0s
render_clip "c05"  "$WORK/s05_end_plate.png" 90 "1.000" "1.020" # 27.0 - 30.0s

cat << LIST > "$WORK/concat.txt"
file 'c01a.mp4'
file 'c01b.mp4'
file 'c02a.mp4'
file 'c02b.mp4'
file 'c02c.mp4'
file 'c02d.mp4'
file 'c02f.mp4'
file 'c03a.mp4'
file 'c03b.mp4'
file 'c04a.mp4'
file 'c04b.mp4'
file 'c04c.mp4'
file 'c05.mp4'
LIST

# Concatenate with crisp cuts & final web-ready H.264 encode (faststart for instant playback everywhere)
ffmpeg -y -hide_banner -loglevel error \
  -f concat -safe 0 -i "$WORK/concat.txt" \
  -c:v libx264 -preset slow -crf 19 -pix_fmt yuv420p -movflags +faststart \
  "$FINAL"

echo "DONE:"
ls -lh "$FINAL"
ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,width,height,r_frame_rate,nb_frames,duration -of default=noprint_wrappers=1 "$FINAL"

const fs = require('fs');

function scan(file) {
  const lines = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
  console.log(`\n====================================================================`);
  console.log(`  VIDEO ENGINE / LIVEKIT AUDIT: ${file} (${lines.length} lines)`);
  console.log(`====================================================================`);

  lines.forEach((l, i) => {
    if (/currentVideoMode|'livekit'|"livekit"|VIDEO_MODE_CONFIG|startHostVideoEngine|startStudentVideoEngine|switchVideoEngine|connectLiveKit|video_mode|videoMode|fallback/i.test(l)) {
      // Skip unrelated audio/blur fallbacks
      if (/Audio|Blur|canvas|Noise|ScreenAudio|setSinkId|fallback.*audio|audioFallback/i.test(l) && !/livekit|currentVideoMode|VIDEO_MODE_CONFIG/i.test(l)) return;
      console.log(`  L${i + 1}: ${l.trim().slice(0, 145)}`);
    }
  });
}

scan('host.html');
scan('student.html');

# 외부 저작물과 라이선스

직접 만든 코드와 에셋에는 [MIT 라이선스](LICENSE)를, 아래 외부 저작물에는 각 항목에 적힌 라이선스를 적용합니다.

## 소프트웨어

모두 MIT 라이선스입니다.

| 이름 | 저작권 | 사용한 곳 | 전문 |
|---|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) | Copyright © 2010-2026 three.js authors | 3D 화면 전체 | [three-LICENSE.txt](public/licenses/three-LICENSE.txt) |
| [Hash without Sine](https://www.shadertoy.com/view/4djSRW) | Copyright (c) 2014 David Hoskins | `src/bike/bikeMaterial.ts`, `src/rider/riderMaterial.ts`, `src/road/roadShader.ts`, `src/world/ridge/ridgeGlsl.ts`, `src/chase/`의 `creature/hunterMaterial.ts`, `finale/fall/chestMaterial.ts`, `finale/fall/stab.ts`, `finale/ride/sleeve.ts`, `scenery/wetGlsl.ts`의 해시 함수 | [HashWithoutSine-LICENSE.txt](public/licenses/HashWithoutSine-LICENSE.txt) |

## 글꼴

모두 SIL Open Font License 1.1을 따릅니다. 글꼴 파일에는 필요한 글자만 남겼습니다.

| 이름 | 저작권 | 사용한 곳 | 전문 |
|---|---|---|---|
| [Barlow Semi Condensed](https://github.com/google/fonts/tree/main/ofl/barlowsemicondensed) | Copyright 2017 The Barlow Project Authors | `public/fonts/road-sign-*.woff2`, 바이크에 새긴 글자, 표지판 그림 | [Barlow-OFL.txt](public/licenses/Barlow-OFL.txt) |
| [IBM Plex Sans KR](https://github.com/google/fonts/tree/main/ofl/ibmplexsanskr) | Copyright © 2017 IBM Corp. with Reserved Font Name "Plex" | `public/fonts/road-hangul-*.woff2` | [IBMPlexSansKR-OFL.txt](public/licenses/IBMPlexSansKR-OFL.txt) |
| [Do Hyeon](https://github.com/google/fonts/tree/main/ofl/dohyeon) | Copyright 2018 The Do Hyeon Project Authors | `public/fonts/road-paint.woff2` | [DoHyeon-OFL.txt](public/licenses/DoHyeon-OFL.txt) |
| [Noto Sans Georgian](https://github.com/google/fonts/tree/main/ofl/notosansgeorgian) | Copyright 2022 The Noto Project Authors | 표지판 그림 | [NotoSansGeorgian-OFL.txt](public/licenses/NotoSansGeorgian-OFL.txt) |

## 소리

미국 국립공원관리청(National Park Service)이 퍼블릭 도메인으로 공개한 녹음입니다. 필요한 부분을 자르고 음색을 조정했습니다.

| 원본 | 사용한 파일 (`public/audio/`) |
|---|---|
| [Thunder](https://www.nps.gov/subjects/sound/sounds-thunder.htm) | `thunder-near.mp3` |
| [Thunder and birds, Yellowstone](https://www.nps.gov/yell/learn/photosmultimedia/sounds-thunder.htm) | `thunder-far.mp3`, `thunder-long.mp3` |
| [Raven, Black Sand Basin](https://www.nps.gov/yell/learn/photosmultimedia/sounds-raven.htm), [Common Raven, Grand Teton](https://www.nps.gov/subjects/sound/sounds-common-raven.htm) | `raven.mp3` |
| [Stream, Muir Woods](https://www.nps.gov/subjects/sound/sounds-stream.htm) | `stream.mp3` |

### ‘동승자’의 추격과 엔딩 소리

[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)으로 공개된 Freesound 녹음을 자르고 음량, 음색, 빠르기를 바꿔 썼습니다. 괴물의 소리는 동물의 울음과 사람의 괴성 녹음을 겹치고 음높이와 울림을 바꿨습니다. `hunt/score.mp3`의 천둥과 낮은 울림은 위에 적은 미국 국립공원관리청의 천둥 녹음에서 가져왔고, `hunt/ending.mp3`에서 멀리 들리는 다른 오토바이는 이 게임이 직접 만든 엔진 소리입니다. 출처를 밝힐 의무는 없지만 제작자 이름을 함께 적습니다.

| 원본 | 제작자 | 사용한 소리 | 사용한 파일 (`public/audio/`) |
|---|---|---|---|
| [Fast Wet Footsteps in Small Shower Cabin.wav](https://freesound.org/people/RutgerMuller/sounds/51148/) | RutgerMuller | 맨발 | `hunt/hunter.mp3` |
| [Metal Pipe Scraped on Concrete in Basement.aif](https://freesound.org/people/RutgerMuller/sounds/104361/) | RutgerMuller | 끌리는 쇠기둥 | `hunt/hunter.mp3` |
| [wet slop plop.wav](https://freesound.org/people/Eneasz/sounds/194456/) | Eneasz | 진흙과 풀 | `hunt/hunter.mp3` |
| [Steel, hollow pipe on concrete, 8 impacts, 400Hz High-Pass.wav](https://freesound.org/people/Bibow/sounds/426850/) | Bibow | 떨어지는 쇠기둥 | `hunt/hunter.mp3` |
| [kettlebell concrete drag metal rock stone earth.wav](https://freesound.org/people/rsellick/sounds/545562/) | rsellick | 노면에 쓸리는 살, 노면을 긁는 장갑, 끌려가는 몸, 밀려나는 바이크, 낙석 | `hunt/hunter.mp3`, `hunt/ending.mp3`, `chase/road.mp3` |
| [crisp slap.wav](https://freesound.org/people/sodaderz/sounds/570180/) | sodaderz | 긴 손이 땅을 치는 소리, 밀려나는 바이크 | `hunt/hunter.mp3`, `hunt/ending.mp3` |
| [Power Kick, Body Impact, 7x](https://freesound.org/people/Kinoton/sounds/586841/) | Kinoton | 구르며 부딪히는 몸, 몸무게가 실린 땅울림, 몸에 맞는 소리, 갈라지는 가슴과 갈비뼈, 꺾이는 목, 금 가는 바이저, 펴지는 척추, 헬멧을 삼키는 입, 등에 올라타는 무게, 팔이 비틀리고 뜯기는 소리, 밀려 들어가는 몸, 부서지는 바이크, 낙석, 승합차 문 | `hunt/hunter.mp3`, `hunt/contact.mp3`, `hunt/ending.mp3`, `chase/road.mp3` |
| [Bodyfall](https://freesound.org/people/magnuswaker/sounds/614064/) | magnuswaker | 구르며 부딪히는 몸, 몸무게가 실린 땅울림, 부서지는 바이크 | `hunt/hunter.mp3`, `hunt/ending.mp3` |
| [Barefoot walking on tiles](https://freesound.org/people/johnnydekk/sounds/614628/) | johnnydekk | 맨발 | `hunt/hunter.mp3` |
| [S35-22 Steel girders wrench and tear; creaking metal.wav](https://freesound.org/people/craigsmith/sounds/675486/) | craigsmith | 뜯기는 쇠기둥, 으스러지는 헬멧 | `hunt/hunter.mp3`, `hunt/ending.mp3` |
| [wetter_rag_rub.wav](https://freesound.org/people/j1987/sounds/677290/) | j1987 | 노면에 쓸리는 살, 발 미끄러짐, 헬멧을 삼키는 입 | `hunt/hunter.mp3`, `hunt/ending.mp3` |
| [Metal_Tangs](https://freesound.org/people/BaggoNotes/sounds/719240/) | BaggoNotes | 목에 걸린 버클, 레버 파손, 등에 올라타는 무게 | `hunt/hunter.mp3`, `hunt/contact.mp3`, `hunt/ending.mp3` |
| [BF_slide the wall](https://freesound.org/people/maatre/sounds/735421/) | maatre | 발 미끄러짐, 끌려가는 몸 | `hunt/hunter.mp3`, `hunt/ending.mp3` |
| [Metal Chair Drags 01](https://freesound.org/people/HECKFRICKER/sounds/753535/) | HECKFRICKER | 끌리는 쇠기둥 | `hunt/hunter.mp3` |
| [SWSH_Swish Of Heavy Stick.Artificial 1_EM](https://freesound.org/people/newlocknew/sounds/794818/) | newlocknew | 날아오는 쇠기둥, 휘두르는 팔, 스치는 소리, 스치는 가지 | `hunt/hunter.mp3`, `hunt/contact.mp3`, `chase/road.mp3` |
| [WET SLAP NOISE](https://freesound.org/people/MaddieCooper/sounds/811615/) | MaddieCooper | 긴 손이 땅을 치는 소리, 눌리는 장갑, 스치는 소리, 움켜쥐는 손, 터지는 바이저, 갈라지는 가슴과 갈비뼈, 팔이 비틀리고 뜯기는 소리, 펴지는 척추, 흐르는 피, 헬멧을 삼키는 입, 꺾이는 다리, 막을 더듬는 손, 몸속의 심장, 등에 올라타는 무게, 재킷을 뚫는 갈비뼈, 밀려 들어가는 몸, 처마 물 | `hunt/hunter.mp3`, `hunt/contact.mp3`, `hunt/ending.mp3`, `chase/road.mp3` |
| [WET SLAP NOISE](https://freesound.org/people/MaddieCooper/sounds/811858/) | MaddieCooper | 긴 손이 땅을 치는 소리, 눌리는 장갑, 스치는 소리, 움켜쥐는 손, 붙잡힌 발목, 터지는 바이저, 팔이 비틀리고 뜯기는 소리, 펴지는 척추, 흐르는 피, 꺾이는 다리, 막을 더듬는 손, 몸속의 심장, 갈라지는 가슴과 갈비뼈, 밀려나는 바이크, 재킷을 뚫는 갈비뼈, 밀려 들어가는 몸, 헬멧을 삼키는 입, 처마 물, 나뭇잎 | `hunt/hunter.mp3`, `hunt/contact.mp3`, `hunt/ending.mp3`, `chase/road.mp3` |
| [Real hand slaps palm hit body arm touch Humdrum](https://freesound.org/people/petercornell/sounds/837241/) | petercornell | 긴 손이 땅을 치는 소리, 밀려나는 바이크 | `hunt/hunter.mp3`, `hunt/ending.mp3` |
| [metal_pipes_collision.wav](https://freesound.org/people/Mihacappy/sounds/848209/) | Mihacappy | 구르는 쇠기둥 | `hunt/hunter.mp3` |
| [Isolated footstep sounds on gravel // Walking on rough gravel road // 18 takes](https://freesound.org/people/serøutōnin--deprivəd/sounds/854495/) | serøutōnin--deprivəd | 자갈 | `hunt/hunter.mp3` |
| [Splashing Footsteps Shallow Water](https://freesound.org/people/ChristopherJngs/sounds/861369/) | ChristopherJngs | 물웅덩이, 흐르는 피, 물에 잠기는 바퀴 | `hunt/hunter.mp3`, `hunt/ending.mp3`, `chase/road.mp3` |
| [Splashing Stomps Impacts Shallow Water](https://freesound.org/people/ChristopherJngs/sounds/861370/) | ChristopherJngs | 구르며 부딪히는 몸, 물웅덩이, 튀는 물, 터지는 바이저, 끌려가는 몸, 흐르는 피 | `hunt/hunter.mp3`, `hunt/ending.mp3` |
| [breathing](https://freesound.org/people/launemax/sounds/274769/) | launemax | 몸속의 숨 | `hunt/ending.mp3` |
| [R26-08-Man Grunts and Strains.wav](https://freesound.org/people/craigsmith/sounds/482796/) | craigsmith | 달리는 동안 라이더의 신음과 비명, 괴물의 신음 흉내 | `hunt/rider.mp3`, `hunt/throat.mp3` |
| [R15-49-Man Hyperventilating and Screaming.wav](https://freesound.org/people/craigsmith/sounds/481741/) | craigsmith | 달리다 잡힌 엔딩에서 라이더의 숨, 신음, 비명 | `hunt/rider.mp3` |
| [R21-14-Man Grunts and Struggles.wav](https://freesound.org/people/craigsmith/sounds/481753/) | craigsmith | 넘어진 엔딩에서 라이더의 숨과 신음 | `hunt/rider.mp3` |
| [Pig - Grunt and Squeal 2 - 96kHz.wav](https://freesound.org/people/JarredGibb/sounds/233175/) | JarredGibb | 괴물의 달리는 숨, 느린 숨, 거센 비명, 으르렁거림, 날숨 | `hunt/throat.mp3` |
| [Pig - Grunt and Squeal 3 - 96kHz.wav](https://freesound.org/people/JarredGibb/sounds/233176/) | JarredGibb | 괴물의 달리는 숨, 느린 숨, 거센 비명, 으르렁거림, 짧은 괴성 | `hunt/throat.mp3` |
| [Pig - Grunt and Squeal 4 - 96kHz.wav](https://freesound.org/people/JarredGibb/sounds/233177/) | JarredGibb | 괴물의 짧은 괴성 | `hunt/throat.mp3` |
| [Pig - Multiple Breaths 1 - 96kHz.wav](https://freesound.org/people/JarredGibb/sounds/233186/) | JarredGibb | 괴물의 달리는 숨, 느린 숨, 공격 전 들숨, 들숨, 날숨 | `hunt/throat.mp3` |
| [Zombie breathing](https://freesound.org/people/giddster/sounds/394941/) | giddster | 괴물의 달리는 숨, 느린 숨, 공격 전 들숨, 들숨 | `hunt/throat.mp3` |
| [Death Rattle.wav](https://freesound.org/people/GentlemanWalrus/sounds/516766/) | GentlemanWalrus | 괴물의 달리는 숨, 느린 숨, 비명, 거센 비명, 짧은 괴성, 날숨 | `hunt/throat.mp3` |
| [INFECTED ZOMBIE MAN DYING GROWL](https://freesound.org/people/spootyskater/sounds/612699/) | spootyskater | 괴물의 달리는 숨, 느린 숨, 비명, 거센 비명, 공격 전 들숨, 붙잡기 전 숨, 힘쓰는 괴성, 으르렁거림, 짧은 괴성, 신음 흉내, 들숨, 날숨 | `hunt/throat.mp3` |
| [Monster heavy breathing and moaning](https://freesound.org/people/rydra_wong/sounds/624592/) | rydra_wong | 괴물의 달리는 숨, 느린 숨, 으르렁거림, 날숨 | `hunt/throat.mp3` |
| [Creature's Last Breath](https://freesound.org/people/qubodup/sounds/813270/) | qubodup | 괴물의 달리는 숨, 느린 숨, 날숨 | `hunt/throat.mp3` |
| [Male panicked screaming](https://freesound.org/people/EskildNP/sounds/876656/) | EskildNP | 괴물의 달리는 숨, 느린 숨, 비명, 거센 비명, 힘쓰는 괴성, 짧은 괴성, 먼 울부짖음, 날숨 | `hunt/throat.mp3` |
| [screams1.wav](https://freesound.org/people/Reitanna/sounds/215384/) | Reitanna | 괴물의 비명, 먼 울부짖음 | `hunt/throat.mp3` |
| [Scream Crescendo/Glissando](https://freesound.org/people/unfa/sounds/613994/) | unfa | 괴물의 먼 울부짖음 | `hunt/throat.mp3` |
| [Pig Squealing.mp3](https://freesound.org/people/TheAcidRomance/sounds/260640/) | TheAcidRomance | 괴물의 비명, 거센 비명, 힘쓰는 괴성, 짧은 괴성 | `hunt/throat.mp3` |
| [Owl Screeches](https://freesound.org/people/Yacob_l/sounds/397690/) | Yacob_l | 괴물의 비명, 거센 비명 | `hunt/throat.mp3` |
| [High Quality Monster Screech](https://freesound.org/people/NaturesTemper/sounds/518297/) | NaturesTemper | 괴물의 먼 울부짖음 | `hunt/throat.mp3` |
| [Dragon Sounds Heavy Breathing Sliced.wav](https://freesound.org/people/Karma-Ron/sounds/547826/) | Karma-Ron | 괴물의 달리는 숨, 느린 숨, 날숨 | `hunt/throat.mp3` |
| [Monster Roars, Snarls, Grunts & Breaths.wav](https://freesound.org/people/JSilverSound/sounds/620563/) | JSilverSound | 괴물의 달리는 숨, 느린 숨, 비명, 거센 비명, 공격 전 들숨, 붙잡기 전 숨, 힘쓰는 괴성, 으르렁거림, 짧은 괴성, 먼 울부짖음, 신음 흉내, 들숨 | `hunt/throat.mp3` |
| [Fox Screams](https://freesound.org/people/Soundburst/sounds/634005/) | Soundburst | 괴물의 비명, 거센 비명, 힘쓰는 괴성, 짧은 괴성, 먼 울부짖음, 신음 흉내 | `hunt/throat.mp3` |
| [Screeching Inhale Pack 01](https://freesound.org/people/FuzzyTuesday/sounds/737561/) | FuzzyTuesday | 괴물의 달리는 숨, 느린 숨, 공격 전 들숨, 들숨 | `hunt/throat.mp3` |
| [Me Throat Creaking](https://freesound.org/people/Breaksmatter2006/sounds/786060/) | Breaksmatter2006 | 괴물의 달리는 숨, 거센 비명, 공격 전 들숨, 힘쓰는 괴성, 으르렁거림, 짧은 괴성, 신음 흉내, 들숨 | `hunt/throat.mp3` |
| [Gargling Throat Cut](https://freesound.org/people/Ben_0815/sounds/868793/) | Ben_0815 | 괴물의 붙잡기 전 숨 | `hunt/throat.mp3` |
| [Scared Male Heavy Breathing](https://freesound.org/people/casiba842/sounds/554307/) | casiba842 | 라이더의 숨 | `hunt/rider.mp3` |
| [click-seatbelt-2-cs.wav](https://freesound.org/people/csproductions/sounds/36839/) | csproductions | 채워지는 턱끈 | `hunt/contact.mp3` |
| [metal pipe foley.wav](https://freesound.org/people/Alternicity/sounds/133101/) | Alternicity | 레버 파손 | `hunt/contact.mp3` |
| [breaking_glass_mirror_Audio_Technica_MB2K.wav](https://freesound.org/people/gladkiy/sounds/276939/) | gladkiy | 거울 파손, 터지는 바이저 | `hunt/contact.mp3`, `hunt/ending.mp3` |
| [BPS-BOXING-PUNCHES-Realistic-Various Body Hits.wav](https://freesound.org/people/bspiller5/sounds/478155/) | bspiller5 | 몸에 맞는 소리, 눌리는 장갑, 붙잡힌 발목, 팔이 비틀리고 뜯기는 소리, 꺾이는 목, 금 가는 바이저, 끌려가는 몸, 헬멧을 삼키는 입, 들려 올라가는 몸, 등에 올라타는 무게 | `hunt/contact.mp3`, `hunt/ending.mp3` |
| [R27-05-Foley Hits - Leather Wood Metal.wav](https://freesound.org/people/craigsmith/sounds/481921/) | craigsmith | 몸에 맞는 소리, 레버 파손, 움켜쥐는 손, 헬멧이 부딪히는 소리, 붙잡힌 발목, 갈라지는 가슴과 갈비뼈, 밀려나는 바이크, 부서지는 바이크, 승합차 문 | `hunt/contact.mp3`, `hunt/ending.mp3`, `chase/road.mp3` |
| [Break Mirror001.wav](https://freesound.org/people/Tetrisrocker/sounds/522230/) | Tetrisrocker | 거울 파손, 터지는 바이저, 부서지는 바이크 | `hunt/contact.mp3`, `hunt/ending.mp3` |
| [Foley_Leather_Stress_Mono.wav](https://freesound.org/people/Nox_Sound/sounds/559079/) | Nox_Sound | 눌리는 장갑, 움켜쥐는 손, 핸들을 쥐어짜는 장갑, 붙잡힌 발목, 팔이 비틀리고 뜯기는 소리, 꺾이는 다리, 들려 올라가는 몸, 헬멧을 삼키는 입, 재킷을 뚫는 갈비뼈 | `hunt/contact.mp3`, `hunt/score.mp3`, `hunt/ending.mp3` |
| [buckle clipping.wav](https://freesound.org/people/korry999/sounds/649853/) | korry999 | 채워지는 턱끈 | `hunt/contact.mp3` |
| [Nylon Jacket or Raincoat](https://freesound.org/people/IENBA/sounds/658410/) | IENBA | 몸에 맞는 소리, 스치는 소리, 움켜쥐는 손, 끌려가는 몸, 들려 올라가는 몸 | `hunt/contact.mp3`, `hunt/ending.mp3` |
| [Breaking plastic](https://freesound.org/people/not_yr/sounds/669657/) | not_yr | 헬멧이 부딪히는 소리, 터지는 바이저, 금 가는 바이저, 으스러지는 헬멧, 이가 바이저를 긁는 소리, 밀려나는 바이크, 부서지는 바이크, 승합차 문 | `hunt/contact.mp3`, `hunt/ending.mp3`, `chase/road.mp3` |
| [Cloth Tearing and Ripping - Flannel, Cotton, Scraps - Close Mic - Long & Slow / Staccato](https://freesound.org/people/ChristopherJngs/sounds/719005/) | ChristopherJngs | 스치는 소리, 팔이 비틀리고 뜯기는 소리 | `hunt/contact.mp3`, `hunt/ending.mp3` |
| [Plastic clip insert & release](https://freesound.org/people/randbsoundbites/sounds/792523/) | randbsoundbites | 채워지는 턱끈, 몸속의 숨, 승합차 비상등 | `hunt/contact.mp3`, `hunt/ending.mp3`, `chase/road.mp3` |
| [Punching](https://freesound.org/people/JadeW40/sounds/816107/) | JadeW40 | 몸에 맞는 소리, 채워지는 턱끈, 거울 파손, 레버 파손, 움켜쥐는 손, 헬멧이 부딪히는 소리, 심장, 붙잡힌 발목, 터지는 바이저, 갈라지는 가슴과 갈비뼈, 팔이 비틀리고 뜯기는 소리, 꺾이는 목, 금 가는 바이저, 펴지는 척추, 으스러지는 헬멧, 끌려가는 몸, 꺾이는 다리, 들려 올라가는 몸, 몸속의 심장, 등에 올라타는 무게, 밀려나는 바이크, 재킷을 뚫는 갈비뼈, 밀려 들어가는 몸, 헬멧을 삼키는 입, 부서지는 바이크 | `hunt/contact.mp3`, `hunt/score.mp3`, `hunt/ending.mp3` |
| [Hard Plastic Crack](https://freesound.org/people/Doshke/sounds/825839/) | Doshke | 헬멧이 부딪히는 소리, 터지는 바이저, 금 가는 바이저, 으스러지는 헬멧 | `hunt/contact.mp3`, `hunt/ending.mp3` |
| [Breaking Plastic Hollow Crunching Crackling Break Snap - Slow & Soft](https://freesound.org/people/ChristopherJngs/sounds/868278/) | ChristopherJngs | 헬멧이 부딪히는 소리, 금 가는 바이저, 으스러지는 헬멧 | `hunt/contact.mp3`, `hunt/ending.mp3` |
| [Leather Creak / Stretching](https://freesound.org/people/IENBA/sounds/536187/) | IENBA | 핸들을 쥐어짜는 장갑, 팔이 비틀리고 뜯기는 소리, 꺾이는 목, 막을 더듬는 손, 헬멧을 삼키는 입, 들려 올라가는 몸, 갈라지는 가슴과 갈비뼈 | `hunt/score.mp3`, `hunt/ending.mp3` |
| [Sticky Mouth Sounds](https://freesound.org/people/qubodup/sounds/50943/) | qubodup | 헬멧을 삼키는 입, 팔이 비틀리고 뜯기는 소리 | `hunt/ending.mp3` |
| [Crack Knuckles Bones.wav](https://freesound.org/people/spenceomatic/sounds/119762/) | spenceomatic | 갈라지는 가슴과 갈비뼈, 노면을 긁는 장갑, 펴지는 척추, 꺾이는 다리, 재킷을 뚫는 갈비뼈, 팔이 비틀리고 뜯기는 소리 | `hunt/ending.mp3` |
| [Ripping Apart Carcass.wav](https://freesound.org/people/ProductionNow/sounds/234236/) | ProductionNow | 갈라지는 가슴과 갈비뼈, 팔이 비틀리고 뜯기는 소리 | `hunt/ending.mp3` |
| [wet cloth.wav](https://freesound.org/people/Alexbuk/sounds/391125/) | Alexbuk | 헬멧을 삼키는 입, 스치는 가지, 나뭇잎 | `hunt/ending.mp3`, `chase/road.mp3` |
| [Cabbage Rip.wav](https://freesound.org/people/neilsher/sounds/411683/) | neilsher | 꺾이는 다리, 갈라지는 가슴과 갈비뼈, 팔이 비틀리고 뜯기는 소리, 부러지는 가지 | `hunt/ending.mp3`, `chase/road.mp3` |
| [boots_leather_bend_creaking_squeeze.wav](https://freesound.org/people/EricsSoundschmiede/sounds/454624/) | EricsSoundschmiede | 등에 올라타는 무게, 밀려 들어가는 몸, 들려 올라가는 몸, 팔이 비틀리고 뜯기는 소리 | `hunt/ending.mp3` |
| [Dog Crunching Crackers](https://freesound.org/people/Bon_Vivant_Pictures/sounds/456366/) | Bon_Vivant_Pictures | 으스러지는 헬멧, 꺾이는 다리, 팔이 비틀리고 뜯기는 소리 | `hunt/ending.mp3` |
| [Finger bones crack](https://freesound.org/people/khenshom/sounds/500797/) | khenshom | 갈라지는 가슴과 갈비뼈, 노면을 긁는 장갑, 꺾이는 목, 펴지는 척추, 으스러지는 헬멧, 꺾이는 다리, 팔이 비틀리고 뜯기는 소리, 헬멧을 삼키는 입 | `hunt/ending.mp3` |
| [Man in some light pain](https://freesound.org/people/khenshom/sounds/500802/) | khenshom | 몸속의 숨 | `hunt/ending.mp3` |
| [Boots Gravel Feet Slide  1_5](https://freesound.org/people/Joao_Janz/sounds/504383/) | Joao_Janz | 노면을 긁는 장갑 | `hunt/ending.mp3` |
| [BODY FALL - V HVY - DIRT](https://freesound.org/people/leonelmail/sounds/504626/) | leonelmail | 끌려가는 몸, 등에 올라타는 무게 | `hunt/ending.mp3` |
| [Shapeshifter shifting shapes](https://freesound.org/people/pfranzen/sounds/505932/) | pfranzen | 막을 더듬는 손, 갈라지는 가슴과 갈비뼈 | `hunt/ending.mp3` |
| [Gut Rip (Unbladed)](https://freesound.org/people/magnuswaker/sounds/530919/) | magnuswaker | 헬멧을 삼키는 입, 팔이 비틀리고 뜯기는 소리, 밀려 들어가는 몸 | `hunt/ending.mp3` |
| [Slap Hand Clap Tile Punch.wav](https://freesound.org/people/DeanOBamos/sounds/577971/) | DeanOBamos | 밀려나는 바이크 | `hunt/ending.mp3` |
| [Rope Tightening.wav](https://freesound.org/people/EugeneEverett/sounds/596513/) | EugeneEverett | 팔이 비틀리고 뜯기는 소리 | `hunt/ending.mp3` |
| [Cloth tearing wet.wav](https://freesound.org/people/Ram_boli/sounds/617028/) | Ram_boli | 팔이 비틀리고 뜯기는 소리, 재킷을 뚫는 갈비뼈 | `hunt/ending.mp3` |
| [RUBBING LEATHER.wav](https://freesound.org/people/trexlasso/sounds/630005/) | trexlasso | 노면을 긁는 장갑, 이가 바이저를 긁는 소리 | `hunt/ending.mp3` |
| [Thick_Foamy_Wet_Cloth_Movement.wav](https://freesound.org/people/gokalp_gonen/sounds/640594/) | gokalp_gonen | 막을 더듬는 손, 몸속의 숨, 팔이 비틀리고 뜯기는 소리, 밀려 들어가는 몸, 헬멧을 삼키는 입, 갈라지는 가슴과 갈비뼈 | `hunt/ending.mp3` |
| [Gore Impact - "LOT OF HEART"](https://freesound.org/people/magnuswaker/sounds/641046/) | magnuswaker | 으스러지는 헬멧, 팔이 비틀리고 뜯기는 소리 | `hunt/ending.mp3` |
| [stitching flesh in the Frankenstein's Lab - extra squelchy version.wav](https://freesound.org/people/HowardV/sounds/646047/) | HowardV | 몸속의 숨, 갈라지는 가슴과 갈비뼈 | `hunt/ending.mp3` |
| [Foley-Neck-Crack-finger-crack.WAV](https://freesound.org/people/roisin.gleeson/sounds/653113/) | roisin.gleeson | 갈라지는 가슴과 갈비뼈, 노면을 긁는 장갑, 꺾이는 목, 펴지는 척추, 으스러지는 헬멧, 꺾이는 다리, 들려 올라가는 몸, 헬멧을 삼키는 입, 재킷을 뚫는 갈비뼈, 팔이 비틀리고 뜯기는 소리 | `hunt/ending.mp3` |
| [Tearing Apart a Juicy Lemon](https://freesound.org/people/CheatinSloth/sounds/738788/) | CheatinSloth | 팔이 비틀리고 뜯기는 소리 | `hunt/ending.mp3` |
| [Bell Pepper Cut & Rip](https://freesound.org/people/greenlinker/sounds/757506/) | greenlinker | 꺾이는 다리, 갈라지는 가슴과 갈비뼈, 재킷을 뚫는 갈비뼈, 팔이 비틀리고 뜯기는 소리 | `hunt/ending.mp3` |
| [Gore Tear 1](https://freesound.org/people/MalikArsYasakani/sounds/814734/) | MalikArsYasakani | 갈라지는 가슴과 갈비뼈, 팔이 비틀리고 뜯기는 소리 | `hunt/ending.mp3` |
| [Man Choking on Blood](https://freesound.org/people/mocklemane/sounds/848177/) | mocklemane | 흐르는 피 | `hunt/ending.mp3` |
| [Bellpepper Crushing](https://freesound.org/people/SomewhatImmoral/sounds/860907/) | SomewhatImmoral | 갈라지는 가슴과 갈비뼈 | `hunt/ending.mp3` |
| [Metallic groan long.wav](https://freesound.org/people/Crinkem/sounds/481787/) | Crinkem | 승합차 문 | `chase/road.mp3` |
| [Metalic groan.wav](https://freesound.org/people/Crinkem/sounds/481788/) | Crinkem | 승합차 문 | `chase/road.mp3` |

## 모델과 텍스처

모두 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) 저작물이며, 게임에 맞게 수정했습니다. 출처를 밝힐 의무는 없지만 제작자 이름을 함께 적습니다.

### 장갑과 ‘동승자’의 몸

| 원본 | 제작자 | 사용한 곳 (`public/models/`) |
|---|---|---|
| [MakeHuman 기본 메시와 골격](https://github.com/makehumancommunity/makehuman) | MakeHuman Team, Data Collection AB, Joel Palmius, Jonas Hauquier | `rider.glb`, `rider-lite.glb`의 장갑 모양과 손가락 움직임, `hunter.glb`의 몸과 얼굴, `finale-ride.glb`와 `finale-fall.glb`의 얼굴 |
| [MakeHuman 시스템 자산의 피부 텍스처](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) (Old Asian Male) | MakeHuman Team | `public/textures/hunter/skin-color.webp`, `hands-color.webp`의 옅은 얼룩. 얼굴에는 쓰지 않았습니다 |

### 도로와 지면

Poly Haven의 텍스처입니다.

| 원본 | 제작자 | 사용한 파일 (`public/textures/`) |
|---|---|---|
| [Asphalt 02](https://polyhaven.com/a/asphalt_02) | Poly Haven | `road/road_cracked_*` |
| [Worn Asphalt](https://polyhaven.com/a/worn_asphalt) | Poly Haven | `road/road_aggregate_*` |
| [Gravel Floor 02](https://polyhaven.com/a/gravel_floor_02) | Jenelle van Heerden, Dimitrios Savva | `ground/ground-*-0` |
| [Stony Dirt Path](https://polyhaven.com/a/stony_dirt_path) | eye-candy.xyz | `ground/ground-*-1` |
| [Withered Grass](https://polyhaven.com/a/withered_grass) | Charlotte Baglioni | `ground/ground-*-2` |
| [Brown Mud 03](https://polyhaven.com/a/brown_mud_03) | Rob Tuytel | `ground/ground-*-3` |
| [Rock Face 04](https://polyhaven.com/a/rock_face_04) | Dimitrios Savva | `ground/ground-*-4` |
| [Forest Leaves 03](https://polyhaven.com/a/forest_leaves_03) | Rob Tuytel, Dimitrios Savva | `ground/ground-*-5` |

### 나무와 풀

Poly Haven의 모델과 텍스처에서 잎과 나무껍질을 가져왔습니다.

| 원본 | 제작자 | 사용한 파일 (`public/textures/veg/`) |
|---|---|---|
| [Bark Brown 02](https://polyhaven.com/a/bark_brown_02) | Rob Tuytel | `bark-0`, `bark-normal-0` |
| [Fir Tree 01](https://polyhaven.com/a/fir_tree_01) | Rob Tuytel, Rico Cilliers | `bark-1`, `bark-normal-1`, `spray-*`, `impostor-*` |
| [Pine Tree 01](https://polyhaven.com/a/pine_tree_01), [Fern 02](https://polyhaven.com/a/fern_02), [Nettle Plant](https://polyhaven.com/a/nettle_plant) | Rob Tuytel, Rico Cilliers | `spray-*`, `impostor-*` |
| [Shrub 01](https://polyhaven.com/a/shrub_01), [Shrub 03](https://polyhaven.com/a/shrub_03), [Shrub 04](https://polyhaven.com/a/shrub_04) | Rico Cilliers | `spray-*`, `impostor-*` |
| [Searsia Lucida](https://polyhaven.com/a/searsia_lucida) | James Ray Cock, Jenelle van Heerden | `spray-*`, `impostor-*` |
| [Grass Medium 01](https://polyhaven.com/a/grass_medium_01) | Rob Tuytel, Rico Cilliers | `spray-*` |

### 바위

Poly Haven의 모델입니다. 세 모델 모두 `public/models/veg-rocks.glb`에 들어 있습니다.

| 원본 | 제작자 | 사용한 텍스처 (`public/textures/veg/`) |
|---|---|---|
| [Rock Moss Set 01](https://polyhaven.com/a/rock_moss_set_01) | Kless Gyzen | `rock-*-0` |
| [Rock Moss Set 02](https://polyhaven.com/a/rock_moss_set_02) | Kless Gyzen | `rock-*-1` |
| [Rock Face 01](https://polyhaven.com/a/rock_face_01) | Dario Barresi | `rock-*-2` |

### 건물과 소품

Poly Haven의 텍스처입니다. Covered Car는 모델도 함께 썼으며 `public/models/`의 `props.bin`과 `props-fine.bin`에 들어 있습니다.

| 원본 | 제작자 | 사용한 파일 (`public/textures/props/`) |
|---|---|---|
| [White Sandstone Bricks 03](https://polyhaven.com/a/white_sandstone_bricks_03) | Rob Tuytel | `ashlar_*` |
| [Bark Brown 02](https://polyhaven.com/a/bark_brown_02) | Rob Tuytel | `bark_*` |
| [Rough Wood](https://polyhaven.com/a/rough_wood) | Rob Tuytel | `beam_*` |
| [Brick Wall 006](https://polyhaven.com/a/brick_wall_006) | Jan Burghardt | `brick_*` |
| [Covered Car](https://polyhaven.com/a/covered_car) | MP | `car_*` |
| [Gray Rocks](https://polyhaven.com/a/gray_rocks) | Dimitrios Savva | `chips_*` |
| [Concrete Wall 008](https://polyhaven.com/a/concrete_wall_008) | Dario Barresi, Charlotte Baglioni | `concrete_*` |
| [Reed Roof 04](https://polyhaven.com/a/reed_roof_04) | Rob Tuytel | `hay_*` |
| [Painted Plaster Wall](https://polyhaven.com/a/painted_plaster_wall) | Amal Kumar | `limewash_*` |
| [Castle Wall Slates](https://polyhaven.com/a/castle_wall_slates) | Rob Tuytel | `masonry_*` |
| [Damaged Plaster](https://polyhaven.com/a/damaged_plaster) | Amal Kumar | `oldplaster_*` |
| [Rusty Metal 02](https://polyhaven.com/a/rusty_metal_02) | Rob Tuytel | `painted_*` |
| [Weathered Planks](https://polyhaven.com/a/weathered_planks) | Dario Barresi, Dimitrios Savva | `planks_*` |
| [Worn Mossy Plasterwall](https://polyhaven.com/a/worn_mossy_plasterwall) | Amal Kumar | `plaster_*` |
| [Mossy Rock](https://polyhaven.com/a/mossy_rock) | Rob Tuytel | `rock_*` |
| [Rusty Metal 04](https://polyhaven.com/a/rusty_metal_04) | Amal Kumar | `sheet_*` |
| [Clay Roof Tiles 02](https://polyhaven.com/a/clay_roof_tiles_02) | Amal Kumar | `tiles_*` |

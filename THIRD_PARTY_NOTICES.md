# 외부 저작물과 라이선스

이 프로젝트에서 직접 만든 코드와 에셋은 [MIT 라이선스](LICENSE)로 공개합니다. 아래에 적은 외부 저작물은 각자의 라이선스를 따릅니다.

## 소프트웨어

모두 MIT 라이선스입니다.

| 이름 | 저작권 | 사용한 곳 | 전문 |
|---|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) | Copyright © 2010-2026 three.js authors | 3D 화면 전체 | [three-LICENSE.txt](public/licenses/three-LICENSE.txt) |
| [Hash without Sine](https://www.shadertoy.com/view/4djSRW) | Copyright (c) 2014 David Hoskins | `src/bike/bikeMaterial.ts`, `src/rider/riderMaterial.ts`, `src/road/roadShader.ts`, `src/world/ridge/ridgeGlsl.ts`의 해시 함수 | [HashWithoutSine-LICENSE.txt](public/licenses/HashWithoutSine-LICENSE.txt) |

## 글꼴

모두 SIL Open Font License 1.1을 따릅니다. 글꼴 파일에는 필요한 글자만 남겼습니다.

| 이름 | 저작권 | 사용한 곳 | 전문 |
|---|---|---|---|
| [Barlow Semi Condensed](https://github.com/google/fonts/tree/main/ofl/barlowsemicondensed) | Copyright 2017 The Barlow Project Authors | `public/fonts/road-sign-*.woff2`, 바이크에 새긴 글자, 표지판 그림 | [Barlow-OFL.txt](public/licenses/Barlow-OFL.txt) |
| [IBM Plex Sans KR](https://github.com/google/fonts/tree/main/ofl/ibmplexsanskr) | Copyright © 2017 IBM Corp. with Reserved Font Name "Plex" | `public/fonts/road-hangul-*.woff2` | [IBMPlexSansKR-OFL.txt](public/licenses/IBMPlexSansKR-OFL.txt) |
| [Do Hyeon](https://github.com/google/fonts/tree/main/ofl/dohyeon) | Copyright 2018 The Do Hyeon Project Authors | `public/fonts/road-paint.woff2` | [DoHyeon-OFL.txt](public/licenses/DoHyeon-OFL.txt) |
| [Noto Sans Georgian](https://github.com/google/fonts/tree/main/ofl/notosansgeorgian) | Copyright 2022 The Noto Project Authors | 표지판 그림 | [NotoSansGeorgian-OFL.txt](public/licenses/NotoSansGeorgian-OFL.txt) |

## 소리

미국 국립공원관리청(National Park Service)이 녹음해 퍼블릭 도메인으로 공개한 소리입니다. 필요한 부분을 잘라 음색을 다듬었습니다.

| 원본 | 사용한 파일 (`public/audio/`) |
|---|---|
| [Thunder](https://www.nps.gov/subjects/sound/sounds-thunder.htm) | `thunder-near.mp3` |
| [Thunder and birds, Yellowstone](https://www.nps.gov/yell/learn/photosmultimedia/sounds-thunder.htm) | `thunder-far.mp3`, `thunder-long.mp3` |
| [Raven, Black Sand Basin](https://www.nps.gov/yell/learn/photosmultimedia/sounds-raven.htm), [Common Raven, Grand Teton](https://www.nps.gov/subjects/sound/sounds-common-raven.htm) | `raven.mp3` |
| [Stream, Muir Woods](https://www.nps.gov/subjects/sound/sounds-stream.htm) | `stream.mp3` |

## 모델과 텍스처

모두 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)으로 공개된 저작물을 게임에 맞게 고쳐 썼습니다. CC0에는 출처를 밝힐 의무가 없지만, 만든 분들의 이름을 함께 남깁니다.

### 장갑

| 원본 | 제작자 | 사용한 곳 (`public/models/`) |
|---|---|---|
| [MakeHuman 기본 메시와 골격](https://github.com/makehumancommunity/makehuman) | MakeHuman Team, Data Collection AB, Joel Palmius, Jonas Hauquier | `rider.glb`, `rider-lite.glb`의 장갑 모양과 손가락 움직임 |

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

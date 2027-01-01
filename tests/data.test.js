'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');

const sandbox = { console };
sandbox.window = sandbox;
sandbox.global = sandbox;

for (const file of ['../js/data.js', '../data/mapPoints.js']) {
  const source = fs.readFileSync(require.resolve(file), 'utf8');
  vm.runInNewContext(source, sandbox, { filename: file });
}

const OC = sandbox.OC;
assert.equal(OC.SILVERDASHER.baseUrl, 'https://nest.garlandtools.cn');
assert.deepEqual(Array.from(OC.SILVERDASHER.territories), [1252, 1346]);
const prepMobs = {
  33: 13879, 37: 13875, 39: 13895, 41: 13913, 42: 13876, 44: 13884,
  49: 14908, 50: 13898, 53: 14887, 55: 14897
};
for (const [id, mob] of Object.entries(prepMobs)) {
  assert.equal(OC.CES[id].spawn_type, true);
  assert.equal(OC.CES[id].prepMobId, mob);
}
// EN/JA names and trigger images mirror EurekaTrackerAutoPopper@840f246.
assert.equal(OC.TERRITORIES[1346].mapId, 1135);
assert.deepEqual(Array.from(OC.TERRITORIES[1346].mapIds), [1135, 1244]);
assert.equal(OC.TERRITORIES[1346].fateIds.length, 11);
assert.equal(OC.TERRITORIES[1346].potIds.length, 2);
assert.equal(OC.TERRITORIES[1346].ceIds.length, 16);
assert.equal(OC.TERRITORIES[1252].towerId, 48);
assert.equal(OC.TERRITORIES[1346].towerId, 64);
assert.equal(OC.TERRITORIES[1252].towerSpawnTimer, 3600);
assert.equal(OC.TERRITORIES[1346].towerSpawnTimer, 3600);
assert.equal(OC.TERRITORIES[1346].name.zh, '蜃景幻界新月岛 北征之章');
assert.equal(OC.TERRITORIES[1252].name.en, 'South Horn');
assert.equal(OC.TERRITORIES[1252].name.ja, '南征編');
assert.equal(OC.TERRITORIES[1346].name.en, 'North Horn');
assert.equal(OC.TERRITORIES[1346].name.ja, '北征編');
assert.equal(OC.CN_PRIMARY_DC, 101);
assert.deepEqual(Array.from(OC.CN_LEGACY_DCS), [101, 102, 103, 104]);
assert.equal(OC.isCnDatacenter(101), true);
assert.equal(OC.isCnDatacenter(104), true);
assert.equal(OC.isCnDatacenter(1), false);
assert.equal(OC.normalizeDatacenter(103), 101);
assert.equal(OC.normalizeDatacenter(4), 4);
assert.equal(OC.sameDatacenterScope(101, 103), true);
assert.equal(OC.sameDatacenterScope(101, 1), false);
assert.equal(OC.sameDatacenterScope(1, 2), false);
assert.equal(OC.DATACENTERS[101].name, '国服');
assert.equal(OC.DATACENTERS[103].name, '国服');

assert.equal(OC.FATES[2074].name.en, 'Raging Thrall');
assert.equal(OC.FATES[2074].name.zh, '暴力牛魔—好战弥诺陶洛斯');
assert.equal(OC.FATES[2074].name.ja, '暴力の牛魔「ミノタウロス・マキア」');
assert.equal(OC.POTS[1976].name.en, 'Pleading Pots (North)');
assert.equal(OC.POTS[1976].name.ja, 'しあわせのマジックポット (北)');
assert.equal(OC.POTS[1977].name.en, 'Persistent Pots (South)');
assert.equal(OC.POTS[1977].name.ja, 'カチカチのマジックポット (南)');
assert.equal(OC.POTS[2072].name.en, 'Daylight Pottery (North)');
assert.equal(OC.POTS[2072].name.ja, '隠されのマジックポット (北)');
assert.equal(OC.POTS[2073].name.zh, '被吹飞的魔法罐(南)');
assert.equal(OC.POTS[2073].name.ja, '飛ばされのマジックポット (南)');
assert.equal(OC.CES[65], undefined);
const southTriggerNames = {
  33: '新月鬼鱼',
  37: '新月墨渍',
  39: '新月比布鲁斯',
  41: '新月小瓣齿鲨',
  42: '新月风扇',
  44: '新月加鲁拉',
};
for (const [id, name] of Object.entries(southTriggerNames)) {
  assert.equal(OC.CES[id].spawn_type, true);
  assert.equal(OC.CES[id].monster.zh, name);
  assert.equal(OC.CES[id].monster_image, `assets/trigger-monsters/${id}.png`);
  const image = fs.readFileSync(require.resolve(`../${OC.CES[id].monster_image}`));
  assert.equal(image.toString('ascii', 1, 4), 'PNG');
}
assert.equal(OC.CES[49].spawn_type, true);
assert.equal(OC.CES[49].monster.en, 'Crescent Wamoura');
assert.equal(OC.CES[49].monster.zh, '新月瓦魔蛾');
assert.equal(OC.CES[49].monster.ja, 'クレセント・ワモーラ');
assert.equal(OC.CES[50].monster.en, 'Crescent Blackguard');
assert.equal(OC.CES[53].monster.en, 'Crescent Big Horn');
assert.equal(OC.CES[55].monster.en, 'Crescent Hellhound');
assert.equal(OC.CES[59].spawn_type, false);
assert.equal(OC.CES[59].monster, undefined);
assert.equal(OC.CES[61].spawn_type, false);
assert.equal(OC.CES[61].monster, undefined);
for (const id of [49, 50, 53, 55]) {
  assert.equal(OC.CES[id].monster_image, `assets/trigger-monsters/${id}.png`);
  const image = fs.readFileSync(require.resolve(`../${OC.CES[id].monster_image}`));
  assert.equal(image.toString('ascii', 1, 4), 'PNG');
}
const triggerImageHashes = {
  33: '3ce26c1af30f3ebf3360a5597ff132acb589f7392e818f8c7155321c2b171493',
  37: '42a98eeb3476278f3b30c685d48ffbe67d1617effe3a1a493e8636cdf02023ee',
  39: '81f3c87be5cfd9acea325e37b86bd410e381dda0eb5b103c1bf3e261615a4501',
  41: '444d3fc61ca1745205ddcd36f5e58f0bfad0691f48063169756e7373daa28932',
  42: '3dd9186eac982932924aac353fa8ce962a0a3e6b8acf117415dd1db5b7c2bdcb',
  44: 'f17d418fe9e80662d33f9c1fd52bdbd4403575c628d18b3af46ed846469c4d74',
  49: '680c818b372bb4d0203cda288d5f8fe9c6e2320981dbd735e9b598d42feabaec',
  50: '175baf21e927b7f6c429700016820ea2008533c2c20d7de93b542142fc3bf09b',
  53: 'e3e7000a1e5525bfa8a90ae3409b9a32ff1ab20970105158d51fc66e8c579534',
  55: '5db868f682d8b6cb42fdbf856e5f4a8a107ae4cca8a8b1819d1cec5f5b8b9e8f',
};
for (const [id, expected] of Object.entries(triggerImageHashes)) {
  const image = fs.readFileSync(require.resolve(`../assets/trigger-monsters/${id}.png`));
  assert.equal(crypto.createHash('sha256').update(image).digest('hex'), expected);
}
assert.equal(OC.ITEMS[49831].name.en, 'Occult Earrings of Magic');
assert.equal(OC.ITEMS[49832].name.en, 'Occult Necklace of Magic');
assert.equal(OC.ITEMS[50974].name.zh, '消幻晶α');
assert.equal(OC.ITEMS[50975].name.en, 'Phantom Dispeller β');
assert.equal(OC.ITEMS[50976].img, 'ui/icon/026000/026230.tex');
assert.equal(OC.ITEMS[51972].name.en, "Blue Mage's Soul Shard");
assert.equal(OC.ITEMS[51974].name.zh, '灵魂碎晶：死灵法师');
assert.equal(OC.ITEMS[51979].name.ja, '探査記録:アルバテル');
assert.equal(OC.ITEMS[51988].cat, 'notes');
assert.equal(OC.WEAKNESS.fire.name.zh, '火');
assert.equal(OC.WEAKNESS.ice.img, 'ui/icon/229000/229984_hr1.tex');
for (const item of Object.values(OC.ITEMS)) {
  if (item.cat === 'notes') assert.match(item.name.zh, /^调查记录：/);
}
assert.deepEqual(Array.from(OC.FATES[2074].drops), [50974]);
assert.deepEqual(Array.from(OC.FATES[2074].weakness), ['fire']);
assert.deepEqual(Array.from(OC.FATES[2081].weakness), ['wind', 'lightning']);
assert.deepEqual(Array.from(OC.POTS[2072].drops), [50976]);
assert.deepEqual(Array.from(OC.POTS[2072].weakness), ['fire']);
assert.deepEqual(Array.from(OC.POTS[2073].drops), [50975]);
assert.deepEqual(Array.from(OC.CES[49].drops), [49826, 49831, 50974]);
assert.deepEqual(Array.from(OC.CES[53].drops), [49827, 49832, 51986, 50975]);
assert.deepEqual(Array.from(OC.CES[50].drops), [49832, 49827, 51988, 50976]);
assert.deepEqual(Array.from(OC.CES[57].drops), [49832, 49827, 51974, 51984, 50975]);
assert.deepEqual(Array.from(OC.CES[59].drops), [49831, 49826, 51972, 51983, 50974]);
assert.deepEqual(Array.from(OC.CES[63].drops), [49831, 49826, 51982, 50976]);
assert.deepEqual(Array.from(OC.CES[49].weakness), ['fire']);
assert.deepEqual(Array.from(OC.CES[58].weakness), ['lightning']);
assert.deepEqual(Array.from(OC.CES[64].drops), []);

const north = OC.TERRITORIES[1346];
for (const id of north.fateIds) assert.ok(OC.FATES[id].name.zh, `FATE ${id} is missing zh-CN`);
for (const id of north.potIds) assert.ok(OC.POTS[id].name.zh, `Pot FATE ${id} is missing zh-CN`);
for (const id of north.ceIds) {
  assert.ok(OC.CES[id].name.zh, `CE ${id} is missing zh-CN`);
  if (OC.CES[id].monster) assert.ok(OC.CES[id].monster.zh, `CE ${id} trigger monster is missing zh-CN`);
}

let i18nLanguage = 'zh';
const i18nSandbox = {
  OC: { Settings: { get() { return i18nLanguage; } } },
};
i18nSandbox.window = i18nSandbox;
vm.runInNewContext(fs.readFileSync(require.resolve('../js/i18n.js'), 'utf8'), i18nSandbox, { filename: '../js/i18n.js' });
assert.equal(i18nSandbox.OC.i18n.t('alert_dispeller'), '出现掉落以下消幻晶的 CE/FATE 时提示：');
assert.equal(i18nSandbox.OC.i18n.t('island_unknown'), '未知');
assert.equal(i18nSandbox.OC.i18n.t('tower_predicted'), '预计');
assert.equal(i18nSandbox.OC.i18n.t('tower_reduced'), '已缩短');
assert.equal(i18nSandbox.OC.i18n.t('settings_tab_treasure'), '寻宝');
assert.equal(i18nSandbox.OC.i18n.t('settings_sd_log_tip'),
  '如果你同时运行 SilverDasher 插件，可以在高级设置中勾选“将消息内容写入 ACT 日志行(Beta)”，能实现悬浮窗进岛后立刻获取当前岛ce/fate刷新时间。');
assert.equal(i18nSandbox.OC.i18n.t('set_data_region_help'), '控制读取的服务器数据，与界面语言独立。');
assert.equal(i18nSandbox.OC.i18n.t('set_radar_coffers'), '宝箱雷达');
assert.equal(i18nSandbox.OC.i18n.t('set_radar_carrots'), '胡萝卜雷达');
assert.equal(i18nSandbox.OC.i18n.t('set_radar_pinned_help'), '收起地图时仍显示雷达面板。');
assert.equal(i18nSandbox.OC.i18n.t('alert_pot_opt'), '魔法罐提前提示');
assert.equal(i18nSandbox.OC.i18n.t('alert_pot_times'), '提前时间');
assert.match(i18nSandbox.OC.i18n.t('alert_pot_times_help'), /中英文逗号/);
assert.match(i18nSandbox.OC.i18n.t('alert_pot_times_help'), /1 秒–10 分钟/);
assert.equal(i18nSandbox.OC.i18n.t('layer_short_reroll'), '续');
assert.equal(i18nSandbox.OC.i18n.t('panel_route'), '跑刀辅助');
assert.equal(i18nSandbox.OC.i18n.t('route_change_layer'), '下一点位于');
assert.equal(i18nSandbox.OC.i18n.t('no_active_island'), '当前国服暂无活跃岛屿');
assert.doesNotMatch(i18nSandbox.OC.i18n.t('auto_hint'), /四大区/);
i18nLanguage = 'en';
assert.match(i18nSandbox.OC.i18n.t('settings_sd_log_tip'), /Write messages to ACT log lines \(Beta\)/);
assert.equal(i18nSandbox.OC.i18n.t('set_lang'), 'Language');
assert.equal(i18nSandbox.OC.i18n.t('set_data_region'), 'Data region');
assert.equal(i18nSandbox.OC.i18n.t('layer_survey'), 'Survey Point');
assert.equal(i18nSandbox.OC.i18n.t('settings_tab_alerts'), 'Alerts');
assert.equal(i18nSandbox.OC.i18n.t('set_radar_coffers'), 'Coffer radar');
assert.equal(i18nSandbox.OC.i18n.t('set_radar_pinned_help'), 'Keep the radar panel visible when the map is collapsed.');
assert.equal(i18nSandbox.OC.i18n.t('minute_short'), 'min');
assert.equal(i18nSandbox.OC.i18n.t('second_short'), 'sec');
assert.equal(i18nSandbox.OC.i18n.t('layer_short_reroll'), 'R');
assert.equal(i18nSandbox.OC.i18n.t('panel_route'), 'Treasure Patrol');
assert.equal(i18nSandbox.OC.i18n.t('route_restart'), 'Replan');
i18nLanguage = 'ja';
assert.match(i18nSandbox.OC.i18n.t('settings_sd_log_tip'), /ACT ログ行にメッセージを書き込む \(Beta\)/);
assert.equal(i18nSandbox.OC.i18n.t('set_lang'), '言語');
assert.equal(i18nSandbox.OC.i18n.t('data_region_global'), 'グローバル版');
assert.equal(i18nSandbox.OC.i18n.t('layer_survey'), '調査地点');
assert.equal(i18nSandbox.OC.i18n.t('settings_tab_general'), '表示');
assert.equal(i18nSandbox.OC.i18n.t('set_radar_carrots'), 'ニンジンレーダー');
assert.equal(i18nSandbox.OC.i18n.t('set_radar_pinned_help'), 'マップを折りたたんでもレーダーを表示します。');
assert.equal(i18nSandbox.OC.i18n.t('alert_pot_times'), '出現前の時間');
assert.equal(i18nSandbox.OC.i18n.t('layer_short_reroll'), '再');
assert.equal(i18nSandbox.OC.i18n.t('panel_route'), '宝箱巡回');
assert.equal(i18nSandbox.OC.i18n.t('route_layer_subterrane'), '地下');

assert.equal(OC.selectMap(1346), true);
assert.equal(OC.MAP.background, 'https://pic.imgdd.cc/i/033yZEk5hNqakHejLVO4sm.png');
assert.equal(OC.MAP.fallbackBackground, 'assets/map-north.png');
assert.equal(OC.MAP.finalFallbackBackground, undefined);
assert.equal(OC.MAP.points.bronze.length, 55);
assert.equal(OC.MAP.points.silver.length, 7);
assert.equal(OC.MAP.points.potNorth.length, 30);
assert.equal(OC.MAP.points.potSouth.length, 30);
assert.equal(OC.MAP.points.potNorth.some(([x, z]) => x === 889.2178 && z === 155.9825), true);
assert.equal(OC.MAP.points.potNorth.some(([x, z]) => x === -269.6122 && z === 875.6997), false);
assert.equal(OC.MAP.points.potSouth.some(([x, z]) => x === -269.6122 && z === 875.6997), true);
assert.equal(OC.MAP.points.potSouth.some(([x, z]) => x === 889.2178 && z === 155.9825), false);
assert.equal(OC.MAP.points.reroll.length, 20);
assert.equal(OC.MAP.points.bunny.length, 25);
assert.equal(OC.MAP.points.survey.length, 13);
assert.deepEqual(Array.from(OC.MAP.encounters[64]), [-320.06552, 422.0136]);
assert.deepEqual(Array.from(OC.MAP.encounters[2084]), [140, -708]);
assert.equal(OC.MAP.encounters[65], undefined);

assert.equal(OC.selectMap(1346, { y: -100 }), true);
assert.equal(OC.MAP.mapId, 1244);
assert.equal(OC.MAP.variant, 'subterrane');
assert.equal(OC.MAP.background, 'https://pic.imgdd.cc/i/033yZEhkYMPHrMX1Bgz9HC.png');
assert.equal(OC.MAP.fallbackBackground, 'assets/map-north-subterrane.png');
assert.equal(OC.MAP.finalFallbackBackground, undefined);
assert.equal(OC.MAP.points.bronze.length, 5);
assert.equal(OC.MAP.points.silver.length, 1);
assert.equal(OC.MAP.points.potNorth.length, 0);
assert.equal(OC.MAP.points.potSouth.length, 0);
assert.equal(OC.MAP.points.reroll.length, 0);
assert.equal(OC.MAP.points.bunny.length, 0);
assert.deepEqual(Array.from(OC.MAP.points.survey[0]), [62, 124]);
assert.deepEqual(Array.from(OC.MAP.points.silver[0]), [223.6532, -30.64362]);
assert.equal(OC.selectMap(1346, { y: -40 }), true);
assert.equal(OC.MAP.mapId, 1135);

const subterraneMap = fs.readFileSync(require.resolve('../assets/map-north-subterrane.png'));
assert.equal(subterraneMap.toString('ascii', 1, 4), 'PNG');
assert.equal(subterraneMap.readUInt32BE(16), 2048);
assert.equal(subterraneMap.readUInt32BE(20), 2048);

OC.Settings = {
  get(key) {
    if (key === 'mapLayers') return { potN: true, potS: true, reroll: true, survey: true };
    if (key === 'lang') return 'en';
    return null;
  },
};
OC.Overlay = { playerPos: null, bossPos: {} };
OC.State = { highlights: [] };
OC.Radar = {
  targets() {
    return [{ id: '40000001', kind: 'bronze', slot: 1, x: 12, z: -34 }];
  },
};
vm.runInNewContext(fs.readFileSync(require.resolve('../js/map.js'), 'utf8'), sandbox, { filename: '../js/map.js' });
const mapTarget = { innerHTML: '' };
OC.Map.render(mapTarget);
assert.match(mapTarget.innerHTML, /href="https:\/\/pic\.imgdd\.cc\/i\/033yZEk5hNqakHejLVO4sm\.png"/);
assert.match(mapTarget.innerHTML, /data-fallback="assets\/map-north\.png"/);
assert.doesNotMatch(mapTarget.innerHTML, /data-final-fallback=/);
assert.match(mapTarget.innerHTML, /onerror="OC\.Map\.handleBackgroundError\(this\)"/);
assert.match(mapTarget.innerHTML, /class="radar-mark radar-bronze"/);
assert.match(mapTarget.innerHTML, /class="radar-label">1<\/text>/);
const backgroundImage = {
  attrs: {
    href: OC.MAP.background,
    'data-fallback': OC.MAP.fallbackBackground,
    'data-final-fallback': OC.MAP.finalFallbackBackground,
  },
  removed: false,
  getAttribute(name) { return this.attrs[name] || ''; },
  setAttribute(name, value) { this.attrs[name] = value; },
  remove() { this.removed = true; },
};
OC.Map.handleBackgroundError(backgroundImage);
assert.equal(backgroundImage.attrs.href, 'assets/map-north.png');
OC.Map.handleBackgroundError(backgroundImage);
assert.equal(backgroundImage.removed, true);
assert.equal((mapTarget.innerHTML.match(/fill="#4a90ff"/g) || []).length, 30);
assert.equal((mapTarget.innerHTML.match(/fill="#ff8a3c"/g) || []).length, 30);
assert.equal((mapTarget.innerHTML.match(/fill="#c56bff"/g) || []).length, 20);
assert.equal((mapTarget.innerHTML.match(/fill="#55e6d4"/g) || []).length, 13);

assert.equal(OC.selectMap(1252), true);
assert.equal(OC.MAP.background, 'https://pic.imgdd.cc/i/033yZEhvlCl64oDk6DXtrl.jpg');
assert.equal(OC.MAP.fallbackBackground, 'assets/map.png');
assert.equal(OC.MAP.finalFallbackBackground, undefined);
assert.equal(OC.MAP.points.survey.length, 12);

console.log('data tests passed');

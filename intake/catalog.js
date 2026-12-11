export const departments = {
  ranger: { name: "山域巡护", can: ["observe", "evidence"] },
  county: {
    name: "属地执法",
    can: ["assess", "evidence", "fine", "remedy", "collect-fine"],
  },
  rescue: { name: "救援核算", can: ["cost", "collect-rescue", "rescue-line", "allocate-rescue"] },
  oversight: {
    name: "公益监督",
    can: ["recommend", "verify", "close", "publish"],
  },
};
export const stages = {
  signal: "待核线索",
  investigating: "调查中",
  dual: "双项责任待核",
  remedy: "整改跟踪",
  review: "监督复核",
  closed: "已闭环",
};
export const actions = {
  observe: "登记线索",
  evidence: "补充证据",
  investigate: "启动调查",
  assess: "确认调查",
  fine: "核定行政处理",
  cost: "核定救援费用",
  rescueLine: "登记行动费用明细",
  allocateRescue: "确定共享行动份额",
  recommend: "发出整改要求",
  remedy: "登记整改进度",
  verify: "复查整改",
  close: "确认闭环",
  collectFine: "登记处罚到账",
  collectRescue: "登记救援到账",
  publish: "冻结批次",
};
export const outcomes = ["substantiated", "unsubstantiated", "inconclusive"];
export const samplePoints = [
  { id: "M-A", name: "雾松岭合成点", zone: "demo-north" },
  { id: "M-B", name: "石门坳合成点", zone: "demo-east" },
  { id: "M-C", name: "冷杉坡合成点", zone: "demo-west" },
];

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  next(): string;
}

/** 抽取需要随机性，注入以便测试可复现。取值范围 [0, 1)。 */
export interface RandomSource {
  next(): number;
}

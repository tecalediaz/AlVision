export type StringBankMessage =
  | { type: "pluck"; id: string; freq: number; amp: number; pos: number; pan: number }
  | { type: "damp"; id: string }
  | { type: "remove"; id: string }
  | { type: "clear" };

export const PROCESSOR_NAME = "alvision-string-bank";

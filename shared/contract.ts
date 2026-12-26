import type { z } from "zod";
export function defineRpc<I extends z.ZodType, O extends z.ZodType>(spec: {
  name: string;
  input: I;
  output: O;
}) {
  return spec;
}
export function defineSettings<S extends z.ZodType>(spec: {
  id: string;
  scope: string;
  version: number;
  schema: S;
}) {
  return spec;
}

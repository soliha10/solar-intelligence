/** A translation of a reference (Russian) dictionary: same keys, any string values. */
export type Dict<T> = { [K in keyof T]: string };

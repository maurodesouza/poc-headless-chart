// The TypeScript type a schema describes, so the tests can hold each schema equal to the type the
// code uses (tests/schema/schemas.test.ts). Covers the subset in json-schema.ts.

type Simplify<T> = { [K in keyof T]: T[K] } & {};

/** The literal keys of an object type (an inferred schema may carry an index signature). */
type KnownKey<K> = string extends K ? never : number extends K ? never : K;

type ObjectFrom<P, R extends PropertyKey> = Simplify<
    {
        readonly [K in keyof P as K extends R
            ? KnownKey<K>
            : never]: FromSchema<P[K]>;
    } & {
        readonly [K in keyof P as K extends R
            ? never
            : KnownKey<K>]?: FromSchema<P[K]>;
    }
>;

type TupleFrom<T> = T extends readonly [infer Head, ...infer Rest]
    ? readonly [FromSchema<Head>, ...TupleFrom<Rest>]
    : readonly [];

/** The type of the values a schema accepts. */
export type FromSchema<S> = S extends { readonly const: infer C }
    ? C
    : S extends { readonly enum: readonly (infer E)[] }
      ? E
      : S extends { readonly oneOf: readonly (infer O)[] }
        ? O extends unknown
            ? FromSchema<O>
            : never
        : S extends { readonly anyOf: readonly (infer O)[] }
          ? O extends unknown
              ? FromSchema<O>
              : never
          : S extends { readonly type: "object"; readonly properties: infer P }
            ? ObjectFrom<
                  P,
                  S extends {
                      readonly required: readonly (infer R extends
                          PropertyKey)[];
                  }
                      ? R
                      : never
              >
            : S extends {
                    readonly type: "object";
                    readonly additionalProperties: infer A extends object;
                }
              ? { readonly [key: string]: FromSchema<A> }
              : S extends { readonly type: "object" }
                ? { readonly [key: string]: never }
                : S extends {
                        readonly type: "array";
                        readonly prefixItems: infer T;
                    }
                  ? TupleFrom<T>
                  : S extends {
                          readonly type: "array";
                          readonly items: infer I;
                      }
                    ? readonly FromSchema<I>[]
                    : S extends { readonly type: "string" }
                      ? string
                      : S extends { readonly type: "number" | "integer" }
                        ? number
                        : S extends { readonly type: "boolean" }
                          ? boolean
                          : S extends { readonly type: "null" }
                            ? null
                            : unknown;

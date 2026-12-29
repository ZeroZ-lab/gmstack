import type {NonEmptyTuple} from "type-fest";

type Assert<T extends true> = T;
type AllowsOne = Assert<[1] extends NonEmptyTuple<number> ? true : false>;
type AllowsMany = Assert<[1, 2] extends NonEmptyTuple<number> ? true : false>;
type RejectsEmpty = Assert<[] extends NonEmptyTuple<number> ? false : true>;
type RejectsWrite = Assert<NonEmptyTuple<number> extends number[] ? false : true>;

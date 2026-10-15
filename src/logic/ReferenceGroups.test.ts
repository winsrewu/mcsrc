import { describe, expect, it } from "vitest";
import { classReferenceCalls, groupReferences } from "./ReferenceGroups";
import type { ReferenceKey, ReferenceString } from "../workers/jar-index/types";
import type { ReferenceMatch as Match } from "./FindAllReferences";
import { toClassName } from "../utils/Names";
import type { DecompileResult } from "../workers/decompile/types";
import type { Token } from "./Tokens";

function match(reference: string): Match {
    return { reference: reference as ReferenceString, queries: [] };
}

const query = "net/minecraft/Target:target:()V" as ReferenceKey;

function result(source: string, tokens: Token[]): DecompileResult {
    return { className: toClassName("net/minecraft/Caller"), source, tokens } as DecompileResult;
}

const lines = (calls: { line: string }[]) => calls.map(call => call.line);

function call(start: number): Token {
    return { type: "method", className: toClassName("net/minecraft/Target"), name: "target", descriptor: "()V", declaration: false, start, length: 6 };
}

describe("reference grouping", () => {
    it("collapses an inner class reference onto its outer class", () => {
        const groups = groupReferences([match("m:net/minecraft/Foo$Bar:run:()V")]);

        expect(groups).toHaveLength(1);
        expect(groups[0].className).toBe("net/minecraft/Foo");
    });

    it("keeps one group per outer class when inner classes are present", () => {
        const groups = groupReferences([
            match("m:net/minecraft/Foo:run:()V"),
            match("m:net/minecraft/Foo$Bar:run:()V"),
            match("m:net/minecraft/Foo$Baz:run:()V"),
        ]);

        expect(groups).toHaveLength(1);
        expect(groups[0].references).toHaveLength(3);
    });

    it("keeps separate classes in separate groups", () => {
        const groups = groupReferences([
            match("m:net/minecraft/Foo:run:()V"),
            match("m:net/minecraft/Other:run:()V"),
        ]);

        expect(groups.map(group => group.className)).toEqual(["net/minecraft/Foo", "net/minecraft/Other"]);
    });

    it("groups a field reference by its class", () => {
        const groups = groupReferences([match("f:net/minecraft/Foo:value:I")]);

        expect(groups[0].className).toBe("net/minecraft/Foo");
    });

    it("groups a class reference by the class itself", () => {
        const groups = groupReferences([match("c:net/minecraft/Foo")]);

        expect(groups[0].className).toBe("net/minecraft/Foo");
    });
});

describe("reference calls", () => {
    it("finds every call to the query in the class", () => {
        const source = "class Caller {\n   void run() {\n      target();\n      other();\n      target();\n   }\n}";

        const calls = classReferenceCalls(
            result(source, [call(source.indexOf("target")), call(source.lastIndexOf("target"))]),
            query,
        );

        expect(lines(calls)).toEqual(["target();", "target();"]);
        expect(calls.map(entry => entry.start)).toEqual([source.indexOf("target"), source.lastIndexOf("target")]);
    });

    it("ignores tokens that declare the query", () => {
        const source = "class Caller {\n   void target() {\n   }\n}";
        const declaration: Token = { type: "method", className: toClassName("net/minecraft/Target"), name: "target", descriptor: "()V", declaration: true, start: source.indexOf("target"), length: 6 };

        expect(classReferenceCalls(result(source, [declaration]), query)).toEqual([]);
    });

    it("ignores calls to a different member of the same class", () => {
        const source = "class Caller {\n   void run() {\n      other();\n   }\n}";
        const other: Token = { type: "method", className: toClassName("net/minecraft/Target"), name: "other", descriptor: "()V", declaration: false, start: source.indexOf("other"), length: 5 };

        expect(classReferenceCalls(result(source, [other]), query)).toEqual([]);
    });

    it("finds a call whose class is an inner class", () => {
        const source = "class Foo {\n   void nested() {\n      target();\n   }\n}";
        const inner: Token = { type: "method", className: toClassName("net/minecraft/Caller$Nested"), name: "target", descriptor: "()V", declaration: false, start: source.indexOf("target"), length: 6 };
        const innerQuery = "net/minecraft/Caller$Nested:target:()V" as ReferenceKey;

        expect(lines(classReferenceCalls(result(source, [inner]), innerQuery))).toEqual(["target();"]);
    });

    it("covers a call made inside a lambda, which is inlined into the class body", () => {
        const source = "class Caller {\n   void run() {\n      Runnable r = () -> target();\n   }\n}";

        expect(lines(classReferenceCalls(result(source, [call(source.indexOf("target"))]), query)))
            .toEqual(["Runnable r = () -> target();"]);
    });

    it("covers a call made from a field initialiser", () => {
        // The static initialiser holding the field initialisers has no body of its own.
        const source = "class Caller {\n   static final int X = target();\n}";

        expect(lines(classReferenceCalls(result(source, [call(source.indexOf("target"))]), query)))
            .toEqual(["static final int X = target();"]);
    });

    it("finds a constructor call by its class", () => {
        const source = "class Caller {\n   void run() {\n      new Target();\n   }\n}";
        const constructor: Token = { type: "class", className: toClassName("net/minecraft/Target"), declaration: false, start: source.indexOf("Target"), length: 6 };

        expect(lines(classReferenceCalls(result(source, [constructor]), "net/minecraft/Target:<init>:()V" as ReferenceKey)))
            .toEqual(["new Target();"]);
    });

    it("finds a class reference", () => {
        const source = "class Caller {\n   void run() {\n      StringRepresentable value = null;\n   }\n}";
        const reference: Token = { type: "class", className: toClassName("net/minecraft/StringRepresentable"), declaration: false, start: source.indexOf("StringRepresentable"), length: 19 };

        expect(lines(classReferenceCalls(result(source, [reference]), "net/minecraft/StringRepresentable" as ReferenceKey)))
            .toEqual(["StringRepresentable value = null;"]);
    });

    it("ignores the declaration of a class", () => {
        const source = "package net.minecraft;\npublic class StringRepresentable {\n}";
        const declaration: Token = { type: "class", className: toClassName("net/minecraft/StringRepresentable"), declaration: true, start: source.indexOf("StringRepresentable"), length: 19 };

        expect(classReferenceCalls(result(source, [declaration]), "net/minecraft/StringRepresentable" as ReferenceKey)).toEqual([]);
    });
});

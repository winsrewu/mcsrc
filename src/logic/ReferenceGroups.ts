import { outerClassName, toClassName, type ClassName } from "../utils/Names";
import type { ReferenceKey, ReferenceString } from "../workers/jar-index/types";
import type { ReferenceMatch } from "./FindAllReferences";
import type { DecompileResult } from "../workers/decompile/types";
import { getTokenLocation, type Token } from "./Tokens";

/** A call to the query, with the position it can be jumped to. */
export interface ReferenceCall {
    /** The character offset of the token in the decompiled source. */
    start: number;
    /** The source line the token sits on. */
    line: string;
}

/** One class that references the query, with every reference made from it. */
export interface ReferenceGroup {
    /** The outer class the group is displayed and opened as. */
    className: ClassName;
    references: ReferenceMatch[];
}

/**
 * The class a reference was made from.
 *
 * A reference is `m:owner:name:descriptor` or `f:owner:name:descriptor`, where the owner is
 * the class containing the reference. A class reference is `c:name`.
 */
function getUsageClass(usage: ReferenceString): ClassName {
    if (usage.startsWith("m:") || usage.startsWith("f:")) {
        return toClassName(usage.slice(2).split(":")[0]);
    }

    return toClassName(usage.slice(2));
}

/**
 * Groups references by the class they are made from, collapsing inner classes onto their
 * outer class. An inner class shares its outer class's decompiled source, so listing it
 * separately would repeat the same file.
 */
export function groupReferences(results: ReferenceMatch[]): ReferenceGroup[] {
    const groups = new Map<ClassName, ReferenceMatch[]>();

    for (const match of results) {
        const className = outerClassName(getUsageClass(match.reference));
        const references = groups.get(className);

        if (references) {
            references.push(match);
        } else {
            groups.set(className, [match]);
        }
    }

    return [...groups.entries()].map(([className, references]) => ({ className, references }));
}

/** Whether a token is the given member, whether it declares or references it. */
function isMember(token: Token, type: "method" | "field", className: ClassName, name: string, descriptor: string): boolean {
    return token.type === type
        && outerClassName(token.className) === className
        && (token as { name?: string }).name === name
        && (token as { descriptor?: string }).descriptor === descriptor;
}

/**
 * Whether a token is what the query names.
 *
 * A class reference is the class name on its own, with no member after it. A constructor is
 * written as `<init>` but shows up in the source as the class itself.
 */
function isTarget(token: Token, query: ReferenceKey): boolean {
    const className = outerClassName(toClassName(query.split(":")[0]));

    if (!query.includes(":")) {
        return token.type === "class" && outerClassName(token.className) === className;
    }

    const [, name, descriptor] = query.split(":");

    if (name === "<init>") {
        return token.type === "class" && outerClassName(token.className) === className;
    }

    return isMember(token, query.includes("(") ? "method" : "field", className, name, descriptor);
}

function lineOf(result: DecompileResult, token: Token): string | undefined {
    const sourceLines = result.source.split("\n");
    const { line } = getTokenLocation(result, token);

    return sourceLines[line - 1]?.trim();
}

/**
 * Every source line of the query's calls in a class, one per call.
 *
 * A reference string names the member that makes the reference and carries no position, so
 * this reads the class rather than a single member. That covers calls made from a static
 * initialiser or from a lambda, neither of which has a body of its own in the source: the
 * field initialisers and a lambda's contents are written into the class body.
 */
export function classReferenceCalls(result: DecompileResult, query: ReferenceKey): ReferenceCall[] {
    return result.tokens
        .filter(token => !token.declaration && isTarget(token, query))
        .flatMap(token => {
            const line = lineOf(result, token);
            // Kept per call rather than per distinct line: two calls on one line are still
            // two calls, and the count is what tells the reader how much is involved.
            return line === undefined ? [] : [{ start: token.start, line }];
        });
}

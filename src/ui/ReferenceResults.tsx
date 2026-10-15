import { useEffect, useState } from "react";
import { useObservable } from "../utils/UseObservable";
import { formatReference, goToReference, goToReferenceAt, referenceResults } from "../logic/FindAllReferences";
import { classReferenceCalls, groupReferences, type ReferenceCall, type ReferenceGroup } from "../logic/ReferenceGroups";
import { openCodeTab } from "../logic/tabs";
import { referencesQuery, selectedFile } from "../logic/State";
import { minecraftJar } from "../logic/MinecraftApi";
import { decompileClass } from "../logic/Decompiler";
import { outerClassName, toClassFilePath, toClassName } from "../utils/Names";
import { theme } from "antd";

interface UsageGroupItemProps {
    group: ReferenceGroup;
    expanded: boolean;
}

const UsageGroupItem = ({ group, expanded }: UsageGroupItemProps) => {
    const query = useObservable(referencesQuery)!;
    const { token } = theme.useToken();

    return (
        <div style={{ marginBottom: "4px" }}>
            <div
                onClick={() => openCodeTab(toClassFilePath(group.className))}
                style={{
                    cursor: "pointer",
                    fontSize: "13px",
                    fontWeight: "bold",
                    transition: "background-color 0.2s",
                    borderRadius: "4px"
                }}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.1)'}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
            >
                {group.className.split("/").pop()}
            </div>
            <div style={{ paddingLeft: "16px" }}>
                {expanded
                    ? <ExpandedReferences group={group} />
                    : group.references.map(({ reference, queries }, index) => (
                        <div
                            key={index}
                            onClick={() => {
                                if (query) goToReference(query, reference, queries);
                            }}
                            style={{
                                cursor: "pointer",
                                fontSize: "12px",
                                transition: "background-color 0.2s",
                                color: token.colorTextSecondary
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.05)'}
                            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                        >
                            {formatReference(reference)}
                        </div>
                    ))}
            </div>
        </div>
    );
};

/** The references made from the active tab's class, all of them jumpable by position. */
const ExpandedReferences = ({ group }: { group: ReferenceGroup }) => {
    const query = useObservable(referencesQuery)!;
    const jar = useObservable(minecraftJar);
    const { token } = theme.useToken();
    const [calls, setCalls] = useState<ReferenceCall[]>([]);

    useEffect(() => {
        let cancelled = false;
        setCalls([]);

        if (!jar || !query) return;

        void (async () => {
            const result = await decompileClass(group.className, jar.jar);
            if (cancelled) return;

            // Every matching token in the class. Scoping to the member that made the reference
            // would hide the calls made from a static initialiser or a lambda, which have no
            // member of their own to scope to.
            setCalls(classReferenceCalls(result, query));
        })();

        return () => { cancelled = true; };
    }, [jar, group, query]);

    const rowStyle = {
        cursor: "pointer",
        fontSize: "12px",
        transition: "background-color 0.2s",
        color: token.colorTextSecondary,
        fontFamily: "monospace",
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        paddingLeft: "8px"
    };

    // The class being listed is what opens; the position carries the exact call.
    const reference = group.references[0];
    const queries = group.references.flatMap(match => match.queries);

    return <>
        {calls.map(call => (
            <div
                key={call.start}
                onClick={() => { if (query && reference) goToReferenceAt(group.className, query, reference.reference, call.start, queries); }}
                style={rowStyle}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.06)'}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
            >
                {call.line}
            </div>
        ))}
    </>;
};

const UsageResults = () => {
    const results = useObservable(referenceResults) || [];
    const activeFile = useObservable(selectedFile);

    const groups = groupReferences(results);
    // An inner class shares its outer class's source, so the outer class is what can be open.
    const activeClassName = activeFile ? outerClassName(toClassName(activeFile)) : undefined;

    return (
        <div style={{ padding: "8px" }}>
            {groups.map((group, index) => (
                <UsageGroupItem key={index} group={group} expanded={group.className === activeClassName} />
            ))}
        </div>
    );
};

export default UsageResults;

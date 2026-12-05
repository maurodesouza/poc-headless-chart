// Adapted from Calendar (fragiola/calendar, packages/react/src/utils/memo-call.tsx), same author
// and licence. A collection part's per-entity call of the app's children function, memoized on
// the function and the entity: the core keeps an unchanged series view, axis or tick the same
// object, so a frame re-renders only what changed. An inline children function is a new one on
// every render of the app, which calls every entity again: pass a stable one for the fewest
// re-renders (React's identity contract, Fragiola components/primitives.md).
import * as React from "react";

interface MemoCallProps {
    /** the children function */
    render: (...args: never[]) => React.ReactNode;
    /** its arguments: the call runs again when one of them, or `render`, is another object */
    args: readonly unknown[];
}

function same(a: MemoCallProps, b: MemoCallProps): boolean {
    return (
        a.render === b.render &&
        a.args.length === b.args.length &&
        a.args.every((arg, index) => Object.is(arg, b.args[index]))
    );
}

/** @internal `render(...args)`, called again only when `render` or an argument changed */
export const MemoCall = React.memo(function MemoCall(props: MemoCallProps) {
    const call = props.render as (
        ...args: readonly unknown[]
    ) => React.ReactNode;
    return <>{call(...props.args)}</>;
}, same);

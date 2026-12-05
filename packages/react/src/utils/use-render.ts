// Adapted from Calendar (fragiola/calendar, packages/react/src/utils/use-render.ts, its copy of
// Dockable's), same author and licence. Generalized to SVG elements: a chart's parts are mostly
// `g`, `path`, `rect` and `line`.
import * as React from "react";
import { mergeProps } from "./merge-props.ts";

/** A callback ref that forwards to every ref in `refs`. */
function mergeRefs<T>(
    ...refs: (React.Ref<T> | undefined)[]
): (value: T | null) => () => void {
    return (value) => {
        const cleanups = refs.map((ref) => {
            if (typeof ref === "function") {
                const cleanup = ref(value);
                return typeof cleanup === "function"
                    ? cleanup
                    : () => ref(null);
            }
            if (ref) {
                ref.current = value;
                return () => {
                    ref.current = null;
                };
            }
            return undefined;
        });
        return () => {
            for (const cleanup of cleanups) {
                cleanup?.();
            }
        };
    };
}

/** Props a `render` function receives: spread them onto the element it returns. */
export type RenderedProps<E extends Element = Element> =
    React.DOMAttributes<E> & {
        ref: React.RefCallback<E>;
        className?: string;
        style?: React.CSSProperties;
        [attribute: string]: unknown;
    };

/**
 * Replaces the element a part renders: an element whose props are merged with the part's
 * (`render={<section />}`), or a function receiving the props and the part's state
 * (`render={(props, state) => <section {...props} />}`). Never `asChild`.
 */
export type RenderProp<State, E extends Element = Element> =
    | React.ReactElement
    | ((props: RenderedProps<E>, state: State) => React.ReactElement);

/** The props every part accepts on top of its element's own. */
export interface PartProps<State, E extends Element = Element> {
    /** replaces the rendered element (never `asChild`) */
    render?: RenderProp<State, E> | undefined;
    /** a class name, or a function of the part's state returning one */
    className?: string | ((state: State) => string | undefined) | undefined;
    /** a style, or a function of the state; the part's structural keys always win */
    style?:
        | React.CSSProperties
        | ((state: State) => React.CSSProperties | undefined)
        | undefined;
    ref?: React.Ref<E> | undefined;
}

/** An SVG part's props: the element's own, less what the part owns, plus the part contract. */
export type SvgPartProps<
    State,
    E extends SVGElement = SVGElement,
    Owned extends string = never,
> = PartProps<State, E> &
    Omit<React.SVGAttributes<E>, "className" | "style" | "children" | Owned>;

/** An HTML part's props. */
export type HtmlPartProps<
    State,
    E extends HTMLElement = HTMLElement,
    Owned extends string = never,
> = PartProps<State, E> &
    Omit<React.HTMLAttributes<E>, "className" | "style" | "children" | Owned>;

/** `data-*` attributes from a record: `true` → present (empty), `false`/`undefined` → absent. */
export function dataAttributes(
    record: Record<string, string | number | boolean | undefined>,
): Record<string, string> {
    const attributes: Record<string, string> = {};
    for (const [key, value] of Object.entries(record)) {
        if (value === true) {
            attributes[`data-${key}`] = "";
        } else if (value !== false && value !== undefined) {
            attributes[`data-${key}`] = String(value);
        }
    }
    return attributes;
}

interface RenderOptions<State> {
    readonly state: State;
    /** the part's own props: attributes, data-*, handlers, children */
    readonly props: Record<string, unknown>;
    /** the part's own ref, merged with the consumer's */
    readonly ref?: React.Ref<Element> | undefined;
    /** structural style: always wins over the consumer's */
    readonly style?: React.CSSProperties | undefined;
}

type AnyProps = Record<string, unknown>;

/**
 * Renders a part's element: resolves `className`/`style` functions against the state, merges the
 * consumer's props over the part's (handlers composed, internal first; structural style keys
 * win), merges refs, and applies `render`.
 */
export function useRenderElement<State>(
    tag: string,
    componentProps: PartProps<State, Element> & object,
    options: RenderOptions<State>,
): React.ReactElement {
    const {
        render,
        className,
        style,
        ref: externalRef,
        ...external
    } = componentProps as PartProps<State, Element> & AnyProps;
    const internalRef = options.ref;
    const renderElement =
        render && typeof render !== "function"
            ? (render as React.ReactElement<AnyProps>)
            : undefined;
    const elementRef = renderElement?.props.ref as
        | React.Ref<Element>
        | undefined;
    // The part's own ref is merged once (its identity is the part's), and the consumer's refs are
    // attached beside it: when one changes on a mounted element (an inline callback ref, a new
    // ref object), a layout effect detaches the old one and attaches the new one, as React does
    // for a ref on a host element. The part's own ref (an engine attach) is never re-run for it.
    const consumerRefs = React.useRef<(React.Ref<Element> | undefined)[]>([]);
    consumerRefs.current = [externalRef, elementRef];
    const mounted = React.useRef<Element | null>(null);
    const attached = React.useRef<{
        refs: readonly (React.Ref<Element> | undefined)[];
        cleanup: () => void;
    } | null>(null);
    const ref = React.useMemo<React.RefCallback<Element>>(
        () => (element: Element | null) => {
            const cleanupOwn = mergeRefs(internalRef)(element);
            const refs = consumerRefs.current;
            attached.current = { refs, cleanup: mergeRefs(...refs)(element) };
            mounted.current = element;
            return () => {
                attached.current?.cleanup();
                attached.current = null;
                mounted.current = null;
                cleanupOwn?.();
            };
        },
        [internalRef],
    );
    React.useLayoutEffect(() => {
        const element = mounted.current;
        const current = attached.current;
        if (!element || !current) return;
        const refs = consumerRefs.current;
        if (refs.every((entry, index) => entry === current.refs[index])) return;
        current.cleanup();
        attached.current = { refs, cleanup: mergeRefs(...refs)(element) };
    });

    const resolvedClassName =
        typeof className === "function" ? className(options.state) : className;
    const resolvedStyle =
        typeof style === "function" ? style(options.state) : style;

    const props = mergeProps(options.props, external);
    if (resolvedClassName !== undefined) {
        props.className = resolvedClassName;
    }
    if (resolvedStyle !== undefined || options.style !== undefined) {
        props.style = { ...resolvedStyle, ...options.style };
    }
    props.ref = ref;

    if (typeof render === "function") {
        return render(props as RenderedProps, options.state);
    }
    if (renderElement) {
        const merged = mergeProps(props, renderElement.props);
        merged.ref = ref;
        if (props.className && renderElement.props.className) {
            merged.className = `${props.className} ${renderElement.props.className}`;
        }
        if (props.style || renderElement.props.style) {
            merged.style = {
                ...(renderElement.props.style as
                    | React.CSSProperties
                    | undefined),
                ...(props.style as React.CSSProperties | undefined),
            };
        }
        return React.cloneElement(renderElement, merged);
    }
    return React.createElement(tag, props);
}

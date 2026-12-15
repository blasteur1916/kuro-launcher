import { Component, createElement, type ComponentType, type ReactNode } from "react";

interface Props {
  pluginId: string;
  fallback: ReactNode;
  children: ReactNode;
}

/** Keeps a crashing plugin component from taking the whole launcher down. */
export class PluginBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(`[plugin:${this.props.pluginId}] render failed`, error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    if (this.props.fallback !== null) return this.props.fallback;
    return (
      <div className="m-6 rounded-2xl bg-red-500/10 p-5 text-sm text-red-200">
        <div className="font-semibold">Plugin “{this.props.pluginId}” crashed</div>
        <pre className="mt-2 whitespace-pre-wrap text-xs text-red-200/70">{this.state.error.message}</pre>
      </div>
    );
  }
}

/** Wraps a plugin component in a `PluginBoundary`. */
export function guard<P extends object>(pluginId: string, Comp: ComponentType<P>, fallback: ReactNode): ComponentType<P> {
  const Guarded = (props: P) => (
    <PluginBoundary pluginId={pluginId} fallback={fallback}>
      {createElement(Comp, props)}
    </PluginBoundary>
  );
  Guarded.displayName = `Plugin(${pluginId})`;
  return Guarded;
}

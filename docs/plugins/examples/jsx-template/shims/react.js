// Kuro's own React instance: a plugin must never bundle a second copy.
const React = globalThis.KuroPlugins.React;
export default React;
export const {
  Children, Component, Fragment, PureComponent, StrictMode, Suspense,
  createContext, createElement, forwardRef, lazy, memo,
  useCallback, useContext, useDeferredValue, useEffect, useId, useLayoutEffect,
  useMemo, useReducer, useRef, useState, useSyncExternalStore, useTransition,
} = React;

import { createContext, useContext } from 'react';

export type ShowToast = (message: string) => void;

export const ToastCtx = createContext<ShowToast>(() => undefined);
export const useToast = () => useContext(ToastCtx);

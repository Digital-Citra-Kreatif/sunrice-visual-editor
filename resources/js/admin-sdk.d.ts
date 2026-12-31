// The panel shares these components on window.Sunrice.modules (build.mjs).
declare module '@imajiner/admin-sdk/ui' {
    import type { ComponentProps, ComponentType, ReactNode } from 'react';
    export function useConfirm(): [
        (question: string, run: () => void, options: {label: string; destructive?: boolean}) => void,
        ReactNode,
    ];
    export const Button: ComponentType<ComponentProps<'button'> & {
        variant?: 'outline' | 'ghost' | 'default' | 'secondary';
        size?: 'sm' | 'default';
    }>;
    export const Dialog: ComponentType<{open: boolean; dirty?: boolean; onOpenChange(open: boolean): void; children: ReactNode}>;
    export const DialogClose: ComponentType<{asChild: boolean; children: ReactNode}>;
    export const DialogContent: ComponentType<ComponentProps<'div'> & {showCloseButton?: boolean}>;
    export const DialogTitle: ComponentType<ComponentProps<'h2'>>;
    export const Select: ComponentType<{value: string; onValueChange(value: string): void; disabled?: boolean; children: ReactNode}>;
    export const SelectTrigger: ComponentType<ComponentProps<'button'> & {size?: 'sm' | 'default'}>;
    export const SelectContent: ComponentType<ComponentProps<'div'>>;
    export const SelectValue: ComponentType<ComponentProps<'span'>>;
    export const SelectItem: ComponentType<ComponentProps<'div'> & {value: string; disabled?: boolean}>;

    /** The media library: a button that opens the panel's dialog to choose, or upload, files. Answers their ids. */
    export const MediaPickerInput: import('react').ComponentType<{
        id: string;
        triggerLabelId?: string;
        value: number | number[] | null;
        multiple: boolean;
        max: number | null;
        types: string[];
        disabled: boolean;
        invalid: boolean;
        onChange: (value: number | number[] | null) => void;
    }>;
}

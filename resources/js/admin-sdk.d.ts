// The one panel component the layout canvas uses: the panel's own copy, shared on
// window.Sunrice.modules (build.mjs), so its type is written here rather than installed.
declare module '@imajiner/admin-sdk/ui' {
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

import { onCleanup } from "solid-js";

type Props = {
    label: string;
    placeholder: string;
    value: string;
    onSave: (value: string) => void;
    class?: string;
};

/**
 * A line of text saved when it is left. Also when it goes away while being
 * typed in: a new game folds the last one's row, note included.
 */
export function TextInput(props: Props) {
    let input: HTMLInputElement | undefined;
    let typed = false;
    const save = () => {
        if (!typed || !input) return;
        typed = false;
        props.onSave(input.value);
    };
    onCleanup(save);

    return (
        <input
            ref={input}
            type="text"
            aria-label={props.label}
            placeholder={props.placeholder}
            value={props.value}
            onInput={() => (typed = true)}
            onChange={save}
            class={props.class}
        />
    );
}

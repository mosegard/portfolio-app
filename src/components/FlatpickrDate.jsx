import { useEffect, useRef } from 'react';
import flatpickr from 'flatpickr';
import 'flatpickr/dist/flatpickr.min.css';
import { Danish } from 'flatpickr/dist/l10n/da.js';

/** Date field in DD/MM/YYYY. The calendar is created on first focus, as the editor shows hundreds of these. */
const FlatpickrDate = ({ value, onChange, onKeyDown }) => {
    const inputRef = useRef(null);
    const pickerRef = useRef(null);
    const onChangeRef = useRef(onChange);
    useEffect(() => { onChangeRef.current = onChange; }, [onChange]);

    useEffect(() => () => pickerRef.current?.destroy(), []);

    useEffect(() => {
        if (pickerRef.current) pickerRef.current.setDate(value, false);
        else inputRef.current.value = value || '';
    }, [value]);

    const openPicker = () => {
        if (pickerRef.current) return;
        pickerRef.current = flatpickr(inputRef.current, {
            defaultDate: value,
            dateFormat: 'd/m/Y',
            locale: Danish,
            allowInput: true,
            onChange: (_, dateStr) => onChangeRef.current(dateStr)
        });
        pickerRef.current.open();
    };

    return <input ref={inputRef} className="w-24 input-base p-1 rounded font-mono cursor-pointer" onFocus={openPicker} onKeyDown={onKeyDown} />;
};
export default FlatpickrDate;

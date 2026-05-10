import React, { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Modal, Platform, Text, TextInput, TouchableOpacity, View } from "react-native";

type ChatPollCloseDateTimePickerModalProps = {
  visible: boolean;
  initialValue: string | null;
  onCancel: () => void;
  onSave: (nextIso: string | null) => void;
};

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"] as const;

let NativeDateTimePickerModule: any = null;
try {
  // Optional dependency: preferred UI when installed.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  NativeDateTimePickerModule = require("@react-native-community/datetimepicker");
} catch {
  NativeDateTimePickerModule = null;
}

/** Check whether a value is a valid `Date` instance with a usable timestamp. */
const isValidDate = (value: unknown): value is Date =>
  value instanceof Date && Number.isFinite(value.getTime());

/** Format a number as a two-digit string for time input fields. */
const pad2 = (value: number): string => String(value).padStart(2, "0");

/** Return the number of days in a given month. */
const daysInMonth = (year: number, monthIndex: number): number =>
  new Date(year, monthIndex + 1, 0).getDate();

/** Return the weekday index for the first day of a given month. */
const startWeekday = (year: number, monthIndex: number): number =>
  new Date(year, monthIndex, 1).getDay();

/** Present native or fallback controls for selecting a poll close date and time. */
export default function ChatPollCloseDateTimePickerModal({
  visible,
  initialValue,
  onCancel,
  onSave,
}: ChatPollCloseDateTimePickerModalProps) {
  const nativePickerAvailable = Boolean(NativeDateTimePickerModule?.default || NativeDateTimePickerModule);
  const NativeDateTimePicker = NativeDateTimePickerModule?.default || null;
  const NativeDateTimePickerAndroid = NativeDateTimePickerModule?.DateTimePickerAndroid || null;

  const [selectedDateValue, setSelectedDateValue] = useState<Date>(() => new Date(Date.now() + 24 * 60 * 60 * 1000));
  const [displayYear, setDisplayYear] = useState<number>(new Date().getFullYear());
  const [displayMonth, setDisplayMonth] = useState<number>(new Date().getMonth());
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(new Date().getMonth());
  const [selectedDay, setSelectedDay] = useState<number>(new Date().getDate());
  const [hoursText, setHoursText] = useState<string>("12");
  const [minutesText, setMinutesText] = useState<string>("00");
  const minutesInputRef = useRef<TextInput>(null);

  useEffect(() => {
    if (!visible) return;

    const now = Date.now();
    const parsedInitial = initialValue && isValidDate(new Date(initialValue)) ? new Date(initialValue) : null;
    const seed =
      parsedInitial && parsedInitial.getTime() > now
        ? parsedInitial
        : new Date(now + 24 * 60 * 60 * 1000);

    setSelectedDateValue(seed);
    setDisplayYear(seed.getFullYear());
    setDisplayMonth(seed.getMonth());
    setSelectedYear(seed.getFullYear());
    setSelectedMonth(seed.getMonth());
    setSelectedDay(seed.getDate());
    setHoursText(pad2(seed.getHours()));
    setMinutesText(pad2(seed.getMinutes()));
  }, [initialValue, visible]);

  const monthLabel = useMemo(() => {
    const d = new Date(displayYear, displayMonth, 1);
    return d.toLocaleString(undefined, { month: "long", year: "numeric" });
  }, [displayMonth, displayYear]);

  const grid = useMemo(() => {
    const start = startWeekday(displayYear, displayMonth);
    const count = daysInMonth(displayYear, displayMonth);
    const cells: Array<number | null> = [];
    for (let i = 0; i < start; i += 1) cells.push(null);
    for (let d = 1; d <= count; d += 1) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [displayMonth, displayYear]);

  const goPrevMonth = () => {
    const next = new Date(displayYear, displayMonth - 1, 1);
    setDisplayYear(next.getFullYear());
    setDisplayMonth(next.getMonth());
  };

  const goNextMonth = () => {
    const next = new Date(displayYear, displayMonth + 1, 1);
    setDisplayYear(next.getFullYear());
    setDisplayMonth(next.getMonth());
  };

  const save = () => {
    if (nativePickerAvailable) {
      const next = selectedDateValue;
      if (!isValidDate(next)) {
        Alert.alert("Invalid date", "Please select a valid date.");
        return;
      }
      if (next.getTime() <= Date.now()) {
        Alert.alert("Invalid date", "Close time must be in the future.");
        return;
      }
      onSave(next.toISOString());
      return;
    }

    const normalizedHours = String(hoursText || "").trim();
    const normalizedMinutes = String(minutesText || "").trim();
    if (!/^\d{1,2}$/.test(normalizedHours) || !/^\d{1,2}$/.test(normalizedMinutes)) {
      Alert.alert("Invalid time", "Enter a valid time (24-hour).");
      return;
    }

    const hours = Number(normalizedHours);
    const minutes = Number(normalizedMinutes);
    if (!Number.isFinite(hours) || !Number.isFinite(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
      Alert.alert("Invalid time", "Enter a valid time (24-hour).");
      return;
    }

    const next = new Date(selectedYear, selectedMonth, selectedDay, hours, minutes, 0, 0);
    if (!isValidDate(next)) {
      Alert.alert("Invalid date", "Please select a valid date.");
      return;
    }

    if (next.getTime() <= Date.now()) {
      Alert.alert("Invalid date", "Close time must be in the future.");
      return;
    }

    onSave(next.toISOString());
  };

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="fade"
      onRequestClose={onCancel}
    >
      <TouchableOpacity
        activeOpacity={1}
        onPress={onCancel}
        className="flex-1 bg-black/70 justify-center items-center px-6"
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => {}}
          className="w-full bg-[#050C19] border border-white/10 rounded-2xl p-5"
        >
          <Text className="text-white text-lg font-bold mb-3">Select close date & time</Text>

          {nativePickerAvailable ? (
            <View>
              {Platform.OS === "ios" && NativeDateTimePicker ? (
                <View className="bg-[#0a1628] border border-white/10 rounded-xl p-2">
                  <NativeDateTimePicker
                    value={selectedDateValue}
                    mode="datetime"
                    display="inline"
                    minimumDate={new Date()}
                    onChange={(_event: unknown, date?: Date) => {
                      if (date && isValidDate(date)) setSelectedDateValue(date);
                    }}
                  />
                </View>
              ) : (
                <View className="bg-[#0a1628] border border-white/10 rounded-xl px-4 py-3">
                  <Text className="text-slate-300 text-xs font-semibold mb-2">Selected</Text>
                  <Text className="text-slate-200 text-sm mb-3">
                    {selectedDateValue ? selectedDateValue.toLocaleString() : "—"}
                  </Text>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => {
                      if (!NativeDateTimePickerAndroid?.open) {
                        Alert.alert(
                          "Setup required",
                          "Native datetime picker is not available. Install @react-native-community/datetimepicker or use the built-in picker."
                        );
                        return;
                      }

                      const base = selectedDateValue || new Date(Date.now() + 24 * 60 * 60 * 1000);

                      NativeDateTimePickerAndroid.open({
                        value: base,
                        mode: "date",
                        is24Hour: true,
                        minimumDate: new Date(),
                        onChange: (event: { type?: string }, date?: Date) => {
                          if (event?.type === "dismissed" || !date) return;

                          const pickedDate = new Date(date);
                          NativeDateTimePickerAndroid.open({
                            value: pickedDate,
                            mode: "time",
                            is24Hour: true,
                            onChange: (event2: { type?: string }, time?: Date) => {
                              if (event2?.type === "dismissed" || !time) return;
                              setSelectedDateValue(new Date(time));
                            },
                          });
                        },
                      });
                    }}
                    className="self-start px-3 py-2 bg-white/10 border border-white/10 rounded-xl"
                  >
                    <Text className="text-slate-200 text-xs font-semibold">Pick date & time</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ) : (
            <View>
              <View className="flex-row items-center justify-between mb-2">
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={goPrevMonth}
              className="px-3 py-2 bg-white/10 border border-white/10 rounded-xl"
            >
              <Text className="text-slate-200 text-sm font-semibold">‹</Text>
            </TouchableOpacity>
            <Text className="text-slate-200 text-sm font-semibold">{monthLabel}</Text>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={goNextMonth}
              className="px-3 py-2 bg-white/10 border border-white/10 rounded-xl"
            >
              <Text className="text-slate-200 text-sm font-semibold">›</Text>
            </TouchableOpacity>
              </View>

              <View className="flex-row px-1 mb-2">
                {WEEKDAYS.map((d, idx) => (
                  <View key={`wd_${idx}`} className="flex-1 h-6 items-center justify-center">
                    <Text className="text-slate-400 text-xs">{d}</Text>
                  </View>
                ))}
              </View>

              <View className="w-full">
                {Array.from({ length: Math.ceil(grid.length / 7) }, (_unused, weekIdx) => {
                  const week = grid.slice(weekIdx * 7, weekIdx * 7 + 7);
                  return (
                    <View key={`week_${weekIdx}`} className="flex-row px-1 mb-1">
                      {week.map((day, dayIdx) => {
                        const isSelected =
                          day !== null &&
                          selectedYear === displayYear &&
                          selectedMonth === displayMonth &&
                          selectedDay === day;

                        const isPastDate = (() => {
                          if (day === null) return false;
                          const today = new Date();
                          const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
                          const candidateStart = new Date(displayYear, displayMonth, day).getTime();
                          return candidateStart < todayStart;
                        })();

                        return (
                          <View key={`cell_${weekIdx}_${dayIdx}`} className="flex-1 h-10 items-center justify-center">
                            {day === null ? (
                              <View className="w-8 h-8" />
                            ) : (
                              <TouchableOpacity
                                activeOpacity={0.85}
                                disabled={isPastDate}
                                onPress={() => {
                                  setSelectedYear(displayYear);
                                  setSelectedMonth(displayMonth);
                                  setSelectedDay(day);
                                }}
                                className={`w-8 h-8 rounded-full items-center justify-center border ${
                                  isPastDate
                                    ? "bg-black/5 border-white/5"
                                    : isSelected
                                      ? "bg-[#01294D] border-[#5eb3f8]/40"
                                      : "bg-black/10 border-white/10"
                                }`}
                              >
                                <Text
                                  className={`text-xs font-semibold ${
                                    isPastDate ? "text-slate-500" : isSelected ? "text-[#5eb3f8]" : "text-slate-200"
                                  }`}
                                >
                                  {day}
                                </Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        );
                      })}
                    </View>
                  );
                })}
              </View>

              <View className="mt-4">
                <Text className="text-slate-300 text-xs font-semibold mb-2">Time (24h)</Text>
                <View className="flex-row items-center">
                  <TextInput
                    value={hoursText}
                    onChangeText={(nextValue) => {
                      const digits = nextValue.replace(/\D/g, "").slice(0, 2);
                      setHoursText(digits);
                      if (digits.length >= 2) {
                        minutesInputRef.current?.focus();
                      }
                    }}
                    placeholder="HH"
                    placeholderTextColor="#64748b"
                    maxLength={2}
                    keyboardType={Platform.OS === "ios" ? "number-pad" : "numeric"}
                    className="bg-[#0a1628] border border-white/10 rounded-xl px-4 py-3 text-white"
                    style={{ width: 84 }}
                  />
                  <Text className="text-slate-200 mx-2 text-lg font-semibold">:</Text>
                  <TextInput
                    ref={minutesInputRef}
                    value={minutesText}
                    onChangeText={(nextValue) => {
                      const digits = nextValue.replace(/\D/g, "").slice(0, 2);
                      setMinutesText(digits);
                    }}
                    placeholder="MM"
                    placeholderTextColor="#64748b"
                    maxLength={2}
                    keyboardType={Platform.OS === "ios" ? "number-pad" : "numeric"}
                    className="bg-[#0a1628] border border-white/10 rounded-xl px-4 py-3 text-white"
                    style={{ width: 84 }}
                  />
                </View>
              </View>
            </View>
          )}

          <View className="flex-row gap-3 mt-5">
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={onCancel}
              className="flex-1 py-3 bg-white/10 rounded-xl items-center"
            >
              <Text className="text-slate-200 font-medium">Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={save}
              className="flex-1 py-3 bg-[#01294D] rounded-xl items-center"
            >
              <Text className="text-[#5eb3f8] font-semibold">Save</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

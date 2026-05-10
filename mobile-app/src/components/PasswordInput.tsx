import React, { useState } from "react";
import { TextInput, TextInputProps, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

type PasswordInputProps = TextInputProps;

/**
 * Render a password field with a built-in visibility toggle.
 */
export default function PasswordInput({
  className = "",
  ...props
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <View className="relative justify-center">
      <TextInput
        {...props}
        secureTextEntry={!visible}
        className={`bg-[#0a1628] border border-white/10 rounded-lg px-4 py-3 pr-12 text-white ${className}`.trim()}
      />
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={visible ? "Hide password" : "Show password"}
        onPress={() => setVisible((current) => !current)}
        className="absolute right-4"
        style={{ top: "50%", transform: [{ translateY: -12 }] }}
      >
        <Ionicons
          name={visible ? "eye-off-outline" : "eye-outline"}
          size={22}
          color="#94a3b8"
        />
      </TouchableOpacity>
    </View>
  );
}

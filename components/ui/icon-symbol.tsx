// Fallback for using MaterialIcons on Android and web.

import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { SymbolWeight, SymbolViewProps } from "expo-symbols";
import { ComponentProps } from "react";
import { type ColorValue, type StyleProp, type TextStyle } from "react-native";

type IconMapping = Partial<
  Record<
    Extract<SymbolViewProps["name"], string>,
    ComponentProps<typeof MaterialIcons>["name"]
  >
>;
type IconSymbolName = keyof typeof MAPPING;
type MaterialIconColor = ComponentProps<typeof MaterialIcons>["color"];

const MAPPING = {
  "house.fill": "home",
  "book.closed.fill": "auto-stories",
  "calendar": "calendar-month",
  "magnifyingglass": "search",
  "gearshape.fill": "tune",
  "camera.fill": "photo-camera",
  "photo.on.rectangle": "photo-library",
  "play.fill": "play-arrow",
  "pause.fill": "pause",
  "chevron.left": "chevron-left",
  "chevron.right": "chevron-right",
  "xmark": "close",
  "checkmark": "check",
  "mappin.and.ellipse": "place",
  "tag.fill": "local-offer",
  "trash": "delete-outline",
  "plus": "add",
  "sparkles": "auto-awesome",
  "clock": "schedule",
  "pencil": "edit",
  "person.crop.circle": "account-circle",
  "icloud.fill": "cloud-done",
  "bell.fill": "notifications",
  "arrow.clockwise": "refresh",
  "paperplane.fill": "send",
  "chevron.left.forwardslash.chevron.right": "code",
} satisfies IconMapping;

export function IconSymbol({
  name,
  size = 24,
  color,
  style,
}: {
  name: IconSymbolName;
  size?: number;
  color: ColorValue;
  style?: StyleProp<TextStyle>;
  weight?: SymbolWeight;
}) {
  return (
    <MaterialIcons
      color={color as MaterialIconColor}
      size={size}
      name={MAPPING[name]}
      style={style}
    />
  );
}

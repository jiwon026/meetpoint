import { Beer, Coffee, UtensilsCrossed, type LucideIcon } from "lucide-react";
import { track } from "@/lib/analytics";
import { useHubContent } from "@/lib/api/hooks";
import type { Place } from "@/lib/api/types";
import { walkMinutes } from "@/lib/format";
import { DEFAULT_PLACE_SORT } from "@/lib/placeSort";

type PreviewKind = "food" | "cafe" | "drink";
const ICONS: Record<PreviewKind, LucideIcon> = { food: UtensilsCrossed, cafe: Coffee, drink: Beer };

type Props = { slug: string; hubId: number; rank: number };

// 펼친 추천 카드에 맛집, 카페, 술집을 한 곳씩 보여준다. 둘러보기 화면과 같은 조회라 넘어가면 다시 부르지 않는다.
// 덤으로 보여주는 정보라 못 불러오면 안내 없이 뺀다.
export function HubPreview({ slug, hubId, rank }: Props) {
  const food = useHubContent(slug, hubId, "food", DEFAULT_PLACE_SORT);
  const cafe = useHubContent(slug, hubId, "cafe", DEFAULT_PLACE_SORT);
  const drink = useHubContent(slug, hubId, "drink", DEFAULT_PLACE_SORT);

  // 불러오는 동안 같은 높이를 잡아 두어 아래의 이동 시간이 밀리지 않게 한다.
  if (food.isPending || cafe.isPending || drink.isPending) {
    return <div data-testid="hub-preview" aria-hidden className="h-[104px] animate-pulse rounded-lg bg-primary-tint" />;
  }

  const foods = (food.data?.items ?? []) as unknown as Place[];
  const cafes = (cafe.data?.items ?? []) as unknown as Place[];
  const drinks = (drink.data?.items ?? []) as unknown as Place[];
  // 카카오의 음식점에는 술집도 섞여 있어 두 목록의 첫 가게가 같을 수 있다.
  const rows = [
    { kind: "food" as const, place: foods[0] },
    { kind: "cafe" as const, place: cafes[0] },
    { kind: "drink" as const, place: drinks.find((place) => place.id !== foods[0]?.id) },
  ].filter((row): row is { kind: PreviewKind; place: Place } => row.place !== undefined);
  if (rows.length === 0) return null;

  return (
    <ul data-testid="hub-preview" className="rounded-lg bg-primary-tint px-3 py-1 text-sm">
      {rows.map(({ kind, place }) => {
        const Icon = ICONS[kind];
        return (
          <li key={kind}>
            <a
              href={place.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => track("hub_preview_clicked", { kind, rank })}
              className="flex h-8 items-center gap-2"
            >
              <Icon size={16} aria-hidden className="shrink-0 text-primary" />
              <span className="truncate font-semibold">{place.name}</span>
              <span className="shrink-0 text-xs text-ink-sub">{place.category}</span>
              <span className="ml-auto shrink-0 text-xs font-semibold text-primary">
                도보 약 {walkMinutes(place.distance_m)}분
              </span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

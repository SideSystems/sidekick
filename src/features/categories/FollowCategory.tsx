import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check } from "@/components/animate-ui/icons/check";
import { Heart } from "@/components/animate-ui/icons/heart";
import { Button } from "@/components/Button";
import { useKickSession } from "@/features/auth/kickSession";
import { toggleCategoryFollow, type CategoryDetail } from "@/kick/unofficial/categories";
import { t } from "@/i18n";

/** Follow / Following, like on kick.com. Kick toggles, so the UI updates optimistically. */
export function FollowCategory({ category }: { category: CategoryDetail }) {
  const session = useKickSession((s) => s.status);
  const queryClient = useQueryClient();
  const key = ["category", category.slug];
  const toggle = useMutation({
    mutationFn: () => toggleCategoryFollow(category.slug),
    onMutate: () => {
      const previous = queryClient.getQueryData<CategoryDetail | null>(key);
      if (previous) {
        const followed = !previous.followed;
        const followers = previous.followers === null ? null : previous.followers + (followed ? 1 : -1);
        queryClient.setQueryData(key, { ...previous, followed, followers });
      }
      return { previous };
    },
    onError: (_error, _vars, context) => context?.previous && queryClient.setQueryData(key, context.previous),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: key }),
  });
  if (session !== "connected") return null;
  return category.followed ? (
    <Button size="sm" onClick={() => toggle.mutate()} disabled={toggle.isPending} title={t("Unfollow this category")}>
      <Check animateOnHover animateOnTap className="size-3.5 text-signal" />
      {t("Following")}
    </Button>
  ) : (
    <Button size="sm" variant="primary" onClick={() => toggle.mutate()} disabled={toggle.isPending}>
      <Heart animateOnHover animateOnTap className="size-3.5" />
      {t("Follow")}
    </Button>
  );
}

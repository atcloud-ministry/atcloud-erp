import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 412, height: 915 }, hasTouch: true });

test("a super admin can promote a legacy participant from a mobile search result", async ({
  page,
}) => {
  await page.goto("/#/login");
  await page
    .getByPlaceholder("Enter your username or email")
    .fill(process.env.FULLSTACK_E2E_USERNAME!);
  await page
    .getByPlaceholder("Enter your password")
    .fill(process.env.FULLSTACK_E2E_PASSWORD!);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Login Successful" })
    .getByRole("button", { name: "OK" })
    .click();

  await page.goto("/#/dashboard/management");
  const search = page.getByRole("textbox", { name: "Search users" });
  await search.fill("Legacy");
  await expect(page.getByText("Showing 1 users")).toBeVisible();
  await page
    .getByRole("button", { name: "Actions for Legacy Participant" })
    .click();
  await page.getByRole("menuitem", { name: "Promote to Leader" }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Confirm Role Promotion",
  });
  await expect(confirmation).toContainText("Legacy Participant");
  const update = page.waitForResponse(
    (response) =>
      /\/api\/users\/[a-f\d]{24}\/role$/.test(response.url()) &&
      response.request().method() === "PUT",
  );
  await confirmation.getByRole("button", { name: "Promote to Leader" }).click();
  const response = await update;
  expect(response.status()).toBe(200);
  expect((await response.json()).data.user).toMatchObject({
    username: "e2e_legacy_user",
    role: "Leader",
  });
  await page
    .getByRole("dialog", { name: "Promotion Successful" })
    .getByRole("button", { name: "OK" })
    .click();
  await expect(search).toHaveValue("Legacy");
  await expect(
    page.getByText("Leader", { exact: true }).filter({ visible: true }),
  ).toBeVisible();

  await page.reload();
  await search.fill("Legacy");
  await expect(page.getByText("Showing 1 users")).toBeVisible();
  await expect(
    page.getByText("Leader", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
});

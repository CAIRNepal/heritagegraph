from django.db import migrations, models


class Migration(migrations.Migration):
    """Track whether a user picked their own username.

    Added with default=True so every EXISTING user is marked as chosen (they
    keep their username and are never prompted), then the default is switched to
    False so only users created from now on are asked.
    """

    dependencies = [
        ("users", "0004_authevent"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="username_chosen",
            field=models.BooleanField(default=True),
        ),
        migrations.AlterField(
            model_name="user",
            name="username_chosen",
            field=models.BooleanField(default=False),
        ),
    ]

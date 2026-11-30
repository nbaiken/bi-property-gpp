from django.contrib import admin

from . import models

for m in (models.Function, models.Directorate, models.City, models.Profile, models.Milestone,
          models.ProjectType, models.Template, models.Project, models.Task, models.CalendarDay):
    admin.site.register(m)
